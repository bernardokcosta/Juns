import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import type { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import type { AnyEvent, MinigameId } from '@juns/engine';
import type { PlaySession } from '../game/session';
import type { Arena, Beat, Quality, Shared } from './arena';
import { gradePass } from './grade';
import { Kit } from './kit';
import { ShedArena } from './shedArena';
import { softDot } from './textures';
import { YardArena } from './yardArena';

const ARENAS: Readonly<Record<MinigameId, new (shared: Shared) => Arena>> = {
  eletroima: ShedArena,
  linha: YardArena,
};

/** A tela 3D. Cada minijogo tem o próprio cenário, montado na primeira vez em que aparece. */
export class GameView {
  readonly camera = new THREE.PerspectiveCamera(34, 1, 0.3, 90);
  onBeat: (beat: Beat) => void = () => {};
  private readonly renderer: THREE.WebGLRenderer;
  private readonly composer: EffectComposer;
  private readonly scenePass: RenderPass;
  private readonly bloom: UnrealBloomPass;
  private readonly grade: ShaderPass;
  private readonly shared: Shared;
  private readonly built = new Map<MinigameId, Arena>();
  private arena: Arena;
  private inMenu = true;
  private time = 0;
  private width = 1;
  private height = 1;
  private quality: Quality;
  private slowFrames = 0;
  private measured = -90;

  constructor(
    private readonly host: HTMLElement,
    quality: Quality,
    first: MinigameId,
  ) {
    this.quality = quality;
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    host.appendChild(this.renderer.domElement);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    this.shared = {
      kit: new Kit(),
      camera: this.camera,
      environment,
      soft: softDot(),
      calm: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0.25 : 1,
      pixelsPerMeter: quality === 'high' ? 100 : 56,
    };
    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(this.renderer, target);
    this.scenePass = new RenderPass(new THREE.Scene(), this.camera);
    this.composer.addPass(this.scenePass);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.5, 0.6, 0.95);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.grade = gradePass();
    this.composer.addPass(this.grade);
    this.arena = this.arenaOf(first);
    this.applyQuality();
  }

  private arenaOf(minigame: MinigameId): Arena {
    let arena = this.built.get(minigame);
    if (!arena) {
      arena = new ARENAS[minigame](this.shared);
      arena.setQuality(this.quality === 'high');
      arena.onBeat = (beat) => this.onBeat(beat);
      this.built.set(minigame, arena);
    }
    return arena;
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
    this.scenePass.scene = this.arena.scene;
    this.inMenu = this.arena.menu = menu;
    this.arena.reset(session);
    this.arena.snapCamera();
    this.resize(true);
  }

  private applyQuality(): void {
    const high = this.quality === 'high';
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, high ? 1.75 : 1));
    for (const arena of this.built.values()) arena.setQuality(high);
    this.bloom.enabled = high;
    for (const target of [this.composer.renderTarget1, this.composer.renderTarget2]) {
      target.samples = high ? 4 : 2;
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
    this.renderer.setSize(width, height);
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(width, height);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.grade.uniforms.aspect!.value = this.camera.aspect;
    this.arena.resize(height * this.renderer.getPixelRatio());
  }

  handle(events: readonly AnyEvent[], session: PlaySession): void {
    this.arena.handle(events, session);
  }

  render(session: PlaySession, dt: number): void {
    this.resize();
    this.time += dt;
    this.arena.update(session, dt);
    const u = this.grade.uniforms;
    u.time!.value = this.time % 10;
    u.flash!.value = this.arena.flash * this.shared.calm;
    u.danger!.value = this.arena.danger;
    this.composer.render(dt);
    this.watchSpeed(dt);
  }

  /** Baixa a qualidade uma vez se a máquina não der conta. */
  private watchSpeed(dt: number): void {
    if (this.quality === 'low' || document.hidden || dt > 0.25) return;
    if (++this.measured <= 0) return;
    if (dt > 0.028) this.slowFrames++;
    if (this.measured < 150) return;
    if (this.slowFrames > 100) {
      this.quality = 'low';
      this.applyQuality();
    }
    this.measured = 0;
    this.slowFrames = 0;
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
    this.composer.dispose();
    this.renderer.dispose();
    this.canvas.remove();
  }
}
