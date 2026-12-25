import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import type { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import type { AnyEvent, MinigameId } from '@juns/engine';
import type { Look } from '../game/look';
import type { PlaySession } from '../game/session';
import type { Arena, Beat, Shared } from './arena';
import { gradePass } from './grade';
import { castUnseen, Kit, separate } from './kit';
import { guessQuality, LADDER, Pacer, pixelRatio, rungOf, type Graphics, type Quality } from './quality';
import { FurnaceArena } from './furnaceArena';
import { ShedArena } from './shedArena';
import { softDot } from './textures';
import { Wardrobe, type Framing } from './wardrobe';
import { YardArena } from './yardArena';

const ARENAS: Readonly<Record<MinigameId, new (shared: Shared) => Arena>> = {
  eletroima: ShedArena,
  linha: YardArena,
  triagem: FurnaceArena,
};

/** Materiais que não ficam prontos neste tempo são desenhados assim mesmo. */
const PREPARE_LIMIT = 10_000;
/** Milissegundos por vez enviando imagens para a placa. */
const SLICE = 8;

/** Imagens de todos os materiais da cena, também as dos materiais montados à mão. */
function texturesOf(scene: THREE.Scene): Set<THREE.Texture> {
  const found = new Set<THREE.Texture>();
  scene.traverse((o) => {
    for (const material of [(o as THREE.Mesh).material].flat()) {
      if (!material) continue;
      for (const value of [...Object.values(material), ...((material.userData.images as THREE.Texture[] | undefined) ?? [])]) if (value instanceof THREE.Texture) found.add(value);
      if (material instanceof THREE.ShaderMaterial) for (const { value } of Object.values(material.uniforms)) if (value instanceof THREE.Texture) found.add(value);
    }
  });
  for (const texture of found) if (!texture.image || texture.isRenderTargetTexture) found.delete(texture);
  return found;
}

/** A tela 3D. Cada minijogo tem o próprio cenário, montado na primeira vez em que aparece. */
export class GameView {
  readonly camera = new THREE.PerspectiveCamera(34, 1, 0.3, 130);
  onBeat: (beat: Beat) => void = () => {};
  private readonly renderer: THREE.WebGLRenderer;
  private readonly composer: EffectComposer;
  private readonly scenePass: RenderPass;
  private readonly bloom: UnrealBloomPass;
  private readonly grade: ShaderPass;
  private readonly shared: Shared;
  private readonly built = new Map<MinigameId, Arena>();
  /** Cenários com os materiais prontos (`true`) ou em preparo (`false`). */
  private readonly prepared = new Map<THREE.Scene, boolean>();
  private arena: Arena;
  private wardrobe: Wardrobe | null = null;
  /** Com o vestiário aberto, o jogo ao fundo não é desenhado. */
  private dressing = false;
  private inMenu = true;
  private time = 0;
  private width = 1;
  private height = 1;
  private rung: number;
  private readonly guess: Quality;
  /** Só no automático. */
  private pacer: Pacer | null = null;
  private frames = 0;
  private readonly casters = new WeakMap<THREE.Scene, (THREE.DirectionalLight | THREE.SpotLight)[]>();

  constructor(
    private readonly host: HTMLElement,
    graphics: Graphics,
    first: MinigameId,
  ) {
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    castUnseen(this.renderer);
    host.appendChild(this.renderer.domElement);
    const gl = this.renderer.getContext();
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    this.guess = guessQuality(String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)));
    this.rung = rungOf(graphics === 'auto' ? this.guess : graphics);
    if (graphics === 'auto') this.pacer = new Pacer(this.rung);

    const environment = this.reflections();
    this.shared = {
      kit: new Kit(),
      camera: this.camera,
      environment,
      soft: softDot(),
      calm: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0.25 : 1,
      pixelsPerMeter: { high: 100, medium: 76, low: 56 }[this.quality],
    };
    // Só a cena precisa de bordas suaves, e ela é desenhada no segundo alvo: os passes trocam de alvo um
    // número par de vezes. O primeiro só leva a imagem pronta de um passe ao outro.
    this.composer = new EffectComposer(this.renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, resolveDepthBuffer: false }));
    this.scenePass = new RenderPass(new THREE.Scene(), this.camera);
    this.composer.addPass(this.scenePass);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.5, 0.6, 0.95);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.grade = gradePass();
    this.composer.addPass(this.grade);
    this.arena = this.arenaOf(first);
    this.applyQuality();
    // O celular joga fora o que está na placa de vídeo quando o jogo fica em segundo plano.
    this.canvas.addEventListener('webglcontextrestored', this.restore);
  }

  /** A luz do ambiente refletida nos materiais. É desenhada na placa, sem cópia na memória. */
  private reflections(): THREE.Texture {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const { texture } = pmrem.fromScene(new RoomEnvironment(), 0.04);
    pmrem.dispose();
    return texture;
  }

  private readonly restore = (): void => {
    const environment = this.reflections();
    this.shared.environment = environment;
    for (const arena of [...this.built.values(), ...(this.wardrobe ? [this.wardrobe] : [])]) arena.scene.environment = environment;
    this.prepared.clear();
    this.prepare(this.scenePass.scene);
    this.resize(true);
    this.pacer?.rest();
  };

  /** Radianos que um pixel da tela cobre na vertical. */
  get anglePerPixel(): number {
    return THREE.MathUtils.degToRad(this.camera.fov) / this.height;
  }

  private arenaOf(minigame: MinigameId): Arena {
    let arena = this.built.get(minigame);
    if (!arena) {
      arena = new ARENAS[minigame](this.shared);
      arena.setQuality(this.quality);
      arena.onBeat = (beat) => this.onBeat(beat);
      this.built.set(minigame, arena);
    }
    return arena;
  }

  /**
   * Prepara os materiais do cenário sem travar a página. Na primeira vez em um computador isso leva
   * segundos; até lá, a tela fica com o último quadro.
   */
  private prepare(scene: THREE.Scene): void {
    if (this.prepared.has(scene)) return;
    this.prepared.set(scene, false);
    // O programa depende de para onde se desenha: tem de ser o mesmo alvo do quadro de verdade.
    this.renderer.setRenderTarget(this.composer.readBuffer);
    this.renderer.compile(scene, this.camera);
    this.renderer.setRenderTarget(null);
    // `compileAsync` quebra se uma roupa é descartada antes de ficar pronta, e a tela ficaria presa
    // até o limite. Aqui a pergunta é aos programas que ainda existem.
    const limit = performance.now() + PREPARE_LIMIT;
    const check = () => {
      const programs = (this.renderer.info.programs ?? []) as unknown as { isReady(): boolean }[];
      if (performance.now() > limit || programs.every((p) => p.isReady())) load();
      else setTimeout(check, 10);
    };
    const textures = [...texturesOf(scene)];
    /** Uma fatia por vez, para a página e a chamada continuarem respondendo. */
    const load = () => {
      const until = performance.now() + SLICE;
      while (textures.length && performance.now() < until) this.renderer.initTexture(textures.pop()!);
      if (textures.length) return void setTimeout(load);
      this.warm(scene);
      this.prepared.set(scene, true);
    };
    check();
  }

  /**
   * Desenha tudo uma vez fora da tela, até o que está escondido. O que a placa só monta no primeiro
   * uso (sombras, malhas, materiais das mortes) travaria o jogo no meio da rodada.
   */
  private warm(scene: THREE.Scene): void {
    const hidden: THREE.Object3D[] = [];
    const culled: THREE.Object3D[] = [];
    scene.traverse((o) => {
      if (!o.visible && !o.getObjectByProperty('isLight', true as never)) hidden.push(o);
      if (o.frustumCulled) culled.push(o);
    });
    for (const o of hidden) o.visible = true;
    for (const o of culled) o.frustumCulled = false;
    this.renderer.setRenderTarget(this.composer.readBuffer);
    // A sombra é preparada com a contagem de luzes do quadro anterior: só o segundo é igual aos do jogo.
    for (let n = 0; n < 2; n++) {
      for (const { shadow } of this.lightsOf(scene)) shadow.needsUpdate = true;
      this.renderer.render(scene, this.camera);
    }
    this.renderer.setRenderTarget(null);
    for (const o of hidden) o.visible = false;
    for (const o of culled) o.frustumCulled = true;
  }

  get quality(): Quality {
    return LADDER[this.rung]!.quality;
  }

  setGraphics(graphics: Graphics): void {
    this.rung = rungOf(graphics === 'auto' ? this.guess : graphics);
    this.pacer = graphics === 'auto' ? new Pacer(this.rung) : null;
    this.applyQuality();
  }

  /** Repinta os avisos do chão no idioma atual. */
  repaint(): void {
    for (const arena of this.built.values()) arena.repaint();
  }

  get canvas(): HTMLCanvasElement {
    return this.renderer.domElement;
  }

  get menu(): boolean {
    return this.inMenu;
  }

  get chainNoise(): number {
    return this.arena.chainNoise;
  }

  /** Troca para o cenário do minijogo desta sessão e monta as pessoas. */
  reset(session: PlaySession, menu: boolean): void {
    this.arena = this.arenaOf(session.minigame);
    // Com o vestiário aberto, a partida do fundo pode recomeçar, mas não toma a tela.
    if (!this.dressing) this.scenePass.scene = this.arena.scene;
    this.inMenu = this.arena.menu = menu;
    this.arena.reset(session);
    separate(this.arena.scene);
    this.arena.snapCamera();
    this.prepare(this.arena.scene);
    this.resize(true);
    this.pacer?.rest();
  }

  /** Abre o vestiário, ou troca a roupa de quem já está nele. */
  dressUp(look: Look, badge: { color: string; number: number }): void {
    this.wardrobe ??= new Wardrobe(this.shared);
    if (!this.dressing) {
      this.wardrobe.setQuality(this.quality);
      this.wardrobe.snapCamera();
      this.dressing = true;
      this.scenePass.scene = this.wardrobe.scene;
    }
    this.wardrobe.dressUp(look, badge);
    this.prepare(this.wardrobe.scene);
  }

  frameWardrobe(framing: Framing, aside: { x: number; y: number }): void {
    this.wardrobe?.frame(framing, aside);
  }

  turnWardrobe(radians: number): void {
    this.wardrobe?.turn(radians);
  }

  leaveWardrobe(): void {
    if (!this.dressing) return;
    this.dressing = false;
    this.wardrobe?.leave();
    this.scenePass.scene = this.arena.scene;
    this.arena.snapCamera();
  }

  private applyQuality(): void {
    const { quality, samples } = LADDER[this.rung]!;
    for (const arena of [...this.built.values(), ...(this.wardrobe ? [this.wardrobe] : [])]) arena.setQuality(quality);
    this.bloom.enabled = quality !== 'low';
    const target = this.composer.renderTarget2;
    if (target.samples !== samples) {
      target.samples = samples;
      target.dispose();
    }
    this.resize(true);
  }

  private resize(force = false): void {
    const width = Math.max(1, this.host.clientWidth);
    const height = Math.max(1, this.host.clientHeight);
    if (!force && width === this.width && height === this.height) return;
    this.width = width;
    this.height = height;
    this.renderer.setPixelRatio(pixelRatio(LADDER[this.rung]!.ratio, width, height, window.devicePixelRatio));
    this.renderer.setSize(width, height);
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(width, height);
    // O brilho é borrado de qualquer jeito: com metade dos pontos custa um quarto.
    if (this.quality === 'medium') this.bloom.setSize((width * this.renderer.getPixelRatio()) / 2, (height * this.renderer.getPixelRatio()) / 2);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.grade.uniforms.aspect!.value = this.camera.aspect;
    this.arena.resize(height * this.renderer.getPixelRatio());
  }

  /** Luzes que fazem sombra. */
  private lightsOf(scene: THREE.Scene): readonly (THREE.DirectionalLight | THREE.SpotLight)[] {
    let lights = this.casters.get(scene);
    if (!lights) {
      lights = [];
      scene.traverse((o) => {
        if ((o instanceof THREE.DirectionalLight || o instanceof THREE.SpotLight) && o.castShadow) lights!.push(o);
      });
      this.casters.set(scene, lights);
    }
    return lights;
  }

  /**
   * Fora do mais bonito, as luzes se revezam: cada quadro refaz a sombra de uma só. No mais leve, com uma
   * luz só, um quadro refaz e o outro não.
   */
  private paceShadows(scene: THREE.Scene): void {
    const lights = this.lightsOf(scene);
    const turn = ++this.frames % Math.max(this.quality === 'low' ? 2 : 1, lights.length);
    lights.forEach(({ shadow }, i) => {
      shadow.autoUpdate = this.quality === 'high';
      // Mapa ainda vazio deixaria tudo na sombra por um quadro.
      if (i === turn || !shadow.map) shadow.needsUpdate = true;
    });
  }

  /** Para onde a mão de quem está no fuzil aponta agora. */
  sight(look: Readonly<{ yaw: number; tilt: number }> | null): void {
    this.arena.sight = look;
  }

  handle(events: readonly AnyEvent[], session: PlaySession): void {
    this.arena.handle(events, session);
  }

  render(session: PlaySession, dt: number): void {
    this.resize();
    this.time += dt;
    const shown = this.dressing && this.wardrobe ? this.wardrobe : this.arena;
    if (shown === this.wardrobe) shown.resize(this.height * this.renderer.getPixelRatio());
    shown.update(session, dt);
    const u = this.grade.uniforms;
    u.time!.value = this.time % 10;
    u.flash!.value = shown.flash * this.shared.calm;
    u.danger!.value = shown.danger;
    this.paceShadows(shown.scene);
    if (!this.prepared.get(shown.scene)) {
      // O vestiário abre escuro: o último quadro do jogo mostraria outra pessoa no lugar da sua.
      if (shown === this.wardrobe) {
        this.renderer.clear();
        shown.snapCamera();
      }
      return;
    }
    this.composer.render(dt);
    if (!document.hidden && this.pacer?.frame(dt)) {
      this.rung = this.pacer.rung;
      this.applyQuality();
    }
  }

  /** Posição na tela, em pixels, logo acima da cabeça da pessoa. */
  labelAt(index: number, out: { x: number; y: number; visible: boolean }): void {
    this.arena.labelAt(index, out);
    out.x *= this.width;
    out.y *= this.height;
  }

  /** Direção no chão da pessoa até o cursor. */
  aimFrom(index: number, clientX: number, clientY: number): number | null {
    const rect = this.canvas.getBoundingClientRect();
    return this.arena.aimFrom(index, ((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
  }

  dispose(): void {
    this.canvas.removeEventListener('webglcontextrestored', this.restore);
    this.composer.dispose();
    this.renderer.dispose();
    this.canvas.remove();
  }
}
