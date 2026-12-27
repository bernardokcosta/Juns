import * as THREE from 'three';
import type { AnyEvent } from '@juns/engine';
import type { PlaySession } from '../game/session';
import type { Grip } from './body';
import { Particles, Stains } from './fx';
import type { Kit } from './kit';
import type { Quality } from './quality';
import { Person, type PersonPose } from './person';
import { slice } from './slices';

/** Momentos do desenho que têm som próprio. */
export type Beat = 'slam' | 'yank' | 'drop' | 'grind' | 'shove' | 'splat' | 'roast' | 'door' | 'hatch';

export interface PersonView {
  person: Person;
  shadow: THREE.Mesh;
  /** `victim` está em uma cena de morte, `dead` ficou no chão, `gone` sumiu. */
  mode: 'alive' | 'victim' | 'dead' | 'gone';
  /** Há quanto tempo está fora sem a morte ter aparecido na tela. */
  missing: number;
}

/** O que todos os cenários dividem. */
export interface Shared {
  kit: Kit;
  camera: THREE.PerspectiveCamera;
  environment: THREE.Texture;
  soft: THREE.Texture;
  /** 1, ou bem menos para quem pediu menos movimento ao sistema. */
  calm: number;
  pixelsPerMeter: number;
}

export const BLOOD = new THREE.Color(0.13, 0.004, 0.003);
export const SPARK = new THREE.Color(1, 0.62, 0.25);
const DUST = new THREE.Color(0.2, 0.19, 0.17);
const FLOOR_UP = new THREE.Vector3(0, 1, 0);

/**
 * Poses de mão de todos os cenários. São a parte mais demorada de vestir alguém: o menu já deixa prontas as de
 * todos, e a partida abre sem esperar por elas.
 */
const HOLDS: readonly (readonly [Grip, Grip])[] = [['cradle', 'trigger'], ['flat', 'flat'], ['fist', 'fist'], ['rest', 'fist']];

/** Em pé, sem fazer nada. */
export const STILL: PersonPose = { speed: 0, action: 'free', holding: false, fear: 0.12, lunging: false, tired: false, stunned: false };

export const ease = (t: number) => {
  const k = Math.max(0, Math.min(1, t));
  return k * k * (3 - 2 * k);
};

/** Um cenário com as próprias luzes, câmera e mortes. */
export abstract class Arena {
  readonly scene = new THREE.Scene();
  /** Rodando ao fundo do menu, sem ninguém jogando. */
  menu = true;
  /** Quanto a luneta aproxima agora: 1 é o normal, menos é mais perto. A mão anda na mesma medida. */
  zoom = 1;
  /** 0 a 1: quem está olhando corre perigo agora. */
  danger = 0;
  flash = 0;
  /** Mira de quem está jogando, direto da mão, sem esperar o próximo passo da simulação. */
  sight: Readonly<{ yaw: number; tilt: number }> | null = null;
  onBeat: (beat: Beat) => void = () => {};

  protected readonly kit: Kit;
  protected readonly camera: THREE.PerspectiveCamera;
  protected readonly calm: number;
  protected readonly sparks: Particles;
  protected readonly blood: Particles;
  protected readonly dust: Particles;
  protected readonly stains = new Stains();
  protected readonly youRing: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  protected people: PersonView[] = [];
  protected time = 0;
  protected shake = 0;
  private readonly shadowMaterial: THREE.MeshBasicMaterial;
  private readonly shadowPlane = new THREE.PlaneGeometry(1.15, 1.15).rotateX(-Math.PI / 2);
  private freshMatch = '';
  private cast = '';
  /** As pessoas desta rodada acabaram de ser montadas, em vez de continuar da anterior. */
  protected fresh = true;
  protected quality: Quality = 'high';
  /** Quantas pessoas do elenco `sewing` já têm as peças prontas. */
  private sewn = 0;
  private sewing = '';

  constructor(shared: Shared) {
    this.kit = shared.kit;
    this.camera = shared.camera;
    this.calm = shared.calm;
    this.scene.environment = shared.environment;
    this.sparks = new Particles(420, true, shared.soft);
    this.blood = new Particles(520, false, shared.soft);
    this.dust = new Particles(200, false, shared.soft);
    this.scene.add(this.stains.group, this.dust.points, this.blood.points, this.sparks.points);
    this.shadowMaterial = new THREE.MeshBasicMaterial({
      map: shared.soft,
      color: 0x000000,
      transparent: true,
      opacity: 0.6,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -6,
    });
    this.youRing = new THREE.Mesh(
      new THREE.RingGeometry(0.56, 0.63, 44).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xe8e2d0, transparent: true, opacity: 0.8, depthWrite: false, fog: false }),
    );
    this.youRing.renderOrder = 3;
    this.youRing.visible = false;
    this.scene.add(this.youRing);
  }

  abstract handle(events: readonly AnyEvent[], session: PlaySession): void;
  abstract update(session: PlaySession, dt: number): void;

  setQuality(quality: Quality): void {
    this.quality = quality;
    this.trim();
  }

  /** No mais leve, tira o relevo fino dos materiais: some de longe e custa em cada pixel. */
  protected trim(): void {
    const seen = new Set<THREE.Material>();
    this.scene.traverse((o) => {
      const material = (o as THREE.Mesh).material as THREE.Material | undefined;
      if (!(material instanceof THREE.MeshStandardMaterial) || seen.has(material)) return;
      seen.add(material);
      const kept = material.userData as { bump?: THREE.Texture };
      if (this.quality === 'low' && material.bumpMap) {
        kept.bump = material.bumpMap;
        material.bumpMap = null;
        material.needsUpdate = true;
      } else if (this.quality !== 'low' && kept.bump) {
        material.bumpMap = kept.bump;
        kept.bump = undefined;
        material.needsUpdate = true;
      }
    });
  }
  /** O idioma mudou: refaz o que está escrito no cenário. */
  abstract repaint(): void;
  /** Volta a câmera para o enquadramento normal sem deslizar. */
  abstract snapCamera(): void;
  /** A tela mudou de tamanho. */
  protected fitCamera(): void {}

  /** 0 a 1: barulho contínuo de corrente. */
  get chainNoise(): number {
    return 0;
  }

  /** Em pé, a tela mostra um trecho do cenário e segue a pessoa. */
  protected get narrow(): boolean {
    return this.camera.aspect < 1.15;
  }

  resize(pixelHeight: number): void {
    for (const p of [this.sparks, this.blood, this.dust]) p.setViewport(pixelHeight, this.camera.fov);
    this.fitCamera();
  }

  private castOf(session: PlaySession): string {
    return JSON.stringify([this.quality, session.roster.map((c) => [c.look, c.color, c.seat])]);
  }

  private dressed({ look, color, seat }: PlaySession['roster'][number]): Person {
    const person = new Person(this.kit, look, { color, number: seat + 1 }, this.quality);
    person.prepare(...HOLDS);
    return person;
  }

  /**
   * Deixa prontas as peças de quem vai entrar, por perto de `ms`, e devolve se não falta nenhuma. Vestir seis
   * pessoas de uma vez leva segundos, e o computador do anfitrião pararia a partida de todos.
   */
  sew(session: PlaySession, ms: number): boolean {
    const cast = this.castOf(session);
    if (cast === this.cast) return true;
    if (cast !== this.sewing) [this.sewing, this.sewn] = [cast, 0];
    return slice(() => {
      for (; this.sewn < session.roster.length; this.sewn++) this.dressed(session.roster[this.sewn]!).dispose();
    }, ms);
  }

  /** Monta as pessoas de uma rodada nova. O sangue só é limpo quando a partida muda. */
  reset(session: PlaySession): void {
    const match = session.roster.map((c) => c.id).join() + session.match.games.map((g) => g.id + g.rounds).join();
    if (session.match.finished === 0 || match !== this.freshMatch) {
      this.clean();
      this.freshMatch = match;
    }
    // Com as mesmas pessoas, elas só se levantam.
    const cast = this.castOf(session);
    this.fresh = cast !== this.cast;
    this.cast = cast;
    if (!this.fresh) {
      for (const v of this.people) {
        v.mode = 'alive';
        v.missing = 0;
        v.person.stand();
        v.person.settle(STILL);
        v.person.root.position.set(0, 0, 0);
        v.person.root.visible = v.shadow.visible = true;
      }
      return;
    }
    for (const p of this.people) {
      p.person.dispose();
      p.shadow.removeFromParent();
    }
    this.people = session.roster.map((c) => {
      const person = this.dressed(c);
      person.settle(STILL);
      this.scene.add(person.root);
      const shadow = new THREE.Mesh(this.shadowPlane, this.shadowMaterial);
      shadow.position.y = 0.012;
      this.scene.add(shadow);
      return { person, shadow, mode: 'alive', missing: 0 };
    });
    this.trim();
  }

  protected clean(): void {
    this.stains.clear();
  }

  /** Onde desenhar a pessoa agora, entre um passo e outro. */
  protected placeOf(session: PlaySession, index: number): { x: number; z: number } {
    const p = session.state.players[index]!;
    const a = session.previous[index] ?? p;
    const slide = session.correction?.[index];
    return {
      x: a.x + (p.x - a.x) * session.alpha + (slide?.x ?? 0),
      z: a.z + (p.z - a.z) * session.alpha + (slide?.z ?? 0),
    };
  }

  protected updateEffects(dt: number): void {
    this.stains.update(dt);
    this.sparks.update(dt);
    this.blood.update(dt);
    this.dust.update(dt);
  }

  protected burst(at: THREE.Vector3, count: number, color: THREE.Color, speed: number): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = speed * (0.3 + Math.random());
      this.sparks.emit(at.x, at.y, at.z, [Math.sin(a) * v, Math.random() * v, Math.cos(a) * v], {
        life: 0.2 + Math.random() * 0.4,
        size: 0.05 + Math.random() * 0.06,
        color,
        gravity: 12,
        drag: 1,
      });
    }
  }

  protected puff(x: number, z: number, count: number, spread: number, y = 0.1): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = spread * (0.4 + Math.random() * 0.8);
      this.dust.emit(x, y, z, [Math.sin(a) * v, 0.2 + Math.random() * 0.5, Math.cos(a) * v], {
        life: 0.5 + Math.random() * 0.5,
        size: 0.25,
        grow: 0.8,
        color: DUST,
        alpha: 0.3,
        drag: 3.5,
      });
    }
  }

  protected spray(at: THREE.Vector3, count: number, push: [number, number, number], spread: number): void {
    for (let i = 0; i < count; i++) {
      const r = () => (Math.random() - 0.5) * 2 * spread;
      this.blood.emit(at.x + r() * 0.12, at.y, at.z + r() * 0.12, [push[0] + r(), push[1] * (0.4 + Math.random() * 0.8) + r() * 0.3, push[2] + r()], {
        life: 0.5 + Math.random() * 0.6,
        // Muitas gotas miúdas e poucos coágulos.
        size: 0.03 + Math.random() ** 3 * 0.17,
        color: BLOOD,
        alpha: 0.95,
        gravity: 12,
        drag: 0.6,
      });
    }
  }

  protected stainFloor(x: number, z: number, size: number): void {
    this.stains.add(new THREE.Vector3(x, 0.006, z), FLOOR_UP, size);
  }

  /** Posição na tela, de 0 a 1, logo acima da cabeça da pessoa. */
  labelAt(index: number, out: { x: number; y: number; visible: boolean }, above = 2.3): void {
    const v = this.people[index];
    if (!v || v.mode !== 'alive' || !v.person.root.visible) {
      out.visible = false;
      return;
    }
    const p = v.person.root.position.clone();
    p.y += above;
    p.project(this.camera);
    out.visible = p.z < 1;
    out.x = p.x * 0.5 + 0.5;
    out.y = -p.y * 0.5 + 0.5;
  }

  /** Direção no chão da pessoa até um ponto da tela, com coordenadas de -1 a 1. */
  aimFrom(index: number, x: number, y: number): number | null {
    const v = this.people[index];
    if (!v) return null;
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(x, y), this.camera);
    // Na altura do peito, senão a mira passa por trás de quem está perto.
    const hit = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.9), new THREE.Vector3());
    if (!hit) return null;
    const p = v.person.root.position;
    return Math.atan2(hit.x - p.x, hit.z - p.z);
  }
}
