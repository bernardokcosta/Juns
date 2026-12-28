import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { suggestedPlan, type MinigameId } from '@juns/engine';
import { PARTS, presetLook, type Look } from '../src/game/look';
import { buildRoster } from '../src/game/roster';
import { LocalSession } from '../src/game/session';
import { castUnseen, Kit } from '../src/three/kit';
import { Person, PERSON_SCALE, type PersonPose } from '../src/three/person';
import type { Quality } from '../src/three/quality';
import { GameView } from '../src/three/view';

/**
 * Bancada para conferir bonecos e cenas quadro a quadro, sem depender do relógio da tela.
 * Com o servidor de desenvolvimento aberto, no console: `lab = await import('/tools/lab.ts')`.
 */

const REST: PersonPose = { speed: 0, action: 'free', holding: false, fear: 0, lunging: false, tired: false, stunned: false };

/** Mostra a folha por cima da página. */
export function show(cells: HTMLCanvasElement[], columns: number): void {
  document.getElementById('lab')?.remove();
  const root = document.createElement('div');
  root.id = 'lab';
  Object.assign(root.style, { position: 'fixed', inset: '0', zIndex: '99999', background: '#222', display: 'grid', gridTemplateColumns: `repeat(${columns}, 1fr)`, gap: '2px', alignContent: 'start', overflow: 'auto' });
  for (const c of cells) {
    c.style.width = '100%';
    root.appendChild(c);
  }
  document.body.appendChild(root);
}

const copy = (from: HTMLCanvasElement, label = ''): HTMLCanvasElement => {
  const c = document.createElement('canvas');
  c.width = from.width;
  c.height = from.height;
  const g = c.getContext('2d')!;
  g.drawImage(from, 0, 0);
  g.fillStyle = '#ff0';
  g.font = `${Math.round(from.height / 18)}px monospace`;
  g.fillText(label, 6, from.height / 16);
  return c;
};

let studio: { renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.PerspectiveCamera; kit: Kit } | null = null;
function openStudio() {
  if (studio) return studio;
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  castUnseen(renderer);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x3a3834);
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.42;
  const key = new THREE.DirectionalLight(0xffe6c4, 2.9);
  key.position.set(1.6, 3.4, 3);
  key.castShadow = true;
  key.shadow.mapSize.setScalar(2048);
  key.shadow.normalBias = 0.02;
  Object.assign(key.shadow.camera, { left: -1.8, right: 1.8, top: 2.4, bottom: -2.4 });
  const rim = new THREE.DirectionalLight(0xff7038, 1.6);
  rim.position.set(-3, 1.6, -2);
  scene.add(key, rim, new THREE.HemisphereLight(0xaab4bd, 0x40362c, 0.9));
  return (studio = { renderer, scene, camera: new THREE.PerspectiveCamera(20, 1, 0.1, 30), kit: new Kit() });
}

export interface Shot {
  look?: Partial<Look>;
  pose?: Partial<PersonPose>;
  yaw?: number;
  /** Altura do olhar, tamanho do quadro e deslocamento lateral, em metros. */
  y?: number;
  span?: number;
  x?: number;
  /** Câmera acima do alvo. */
  over?: number;
  label?: string;
  quality?: Quality;
  after?: (person: Person, scene: THREE.Scene, kit: Kit) => void;
}

/** Fotos de bonecos parados em uma pose. */
export function people(shots: Shot[], columns = 6, size = 360): void {
  const { renderer, scene, camera, kit } = openStudio();
  renderer.setSize(size, size);
  const cells = shots.map((s) => {
    const person = new Person(kit, { ...presetLook(0), ...s.look }, { color: '#a8402c', number: 1 }, s.quality);
    person.root.rotation.y = s.yaw ?? 0.35;
    for (let k = 0; k < 60; k++) person.update(1 / 30, { ...REST, ...s.pose });
    const extra = new THREE.Group();
    scene.add(person.root, extra);
    s.after?.(person, extra as unknown as THREE.Scene, kit);
    const y = (s.y ?? 1) * PERSON_SCALE;
    const far = ((s.span ?? 2) * PERSON_SCALE) / 2 / Math.tan((10 * Math.PI) / 180);
    const x = (s.x ?? 0) * PERSON_SCALE;
    camera.position.set(x, y + (s.over ?? 0.04) * far, far);
    camera.lookAt(x, y, 0);
    renderer.render(scene, camera);
    scene.remove(person.root, extra);
    person.dispose();
    return copy(renderer.domElement, s.label ?? '');
  });
  show(cells, columns);
}

/** Todas as opções de uma parte, de um ângulo só. */
export const every = (part: keyof typeof PARTS, base: Shot): Shot[] =>
  Array.from({ length: PARTS[part] }, (_, i) => ({ ...base, label: `${part} ${i}`, look: { ...base.look, [part]: i } }));

let stage: { view: GameView; host: HTMLElement; id: MinigameId } | null = null;

export interface Film {
  minigame: MinigameId;
  you?: boolean;
  count?: number;
  seed?: number;
  hz?: number;
  width?: number;
  height?: number;
  columns?: number;
  /** Olha a partida a cada passo; devolve true para começar a filmar. O que acontece nela só a semente muda. */
  run?: (session: LocalSession, view: GameView, t: number) => boolean | void;
  /** Instantes das fotos, em segundos depois de começar a filmar. */
  at: number[];
  /** Muda a câmera antes de cada foto. */
  camera?: (camera: THREE.PerspectiveCamera, view: GameView, t: number) => void;
  limit?: number;
  quality?: Quality;
}

/** Roda uma partida de verdade em passos fixos e fotografa os instantes pedidos. */
export async function film(f: Film): Promise<string> {
  const { width = 640, height = 400, hz = 60, limit = 120 } = f;
  if (!stage) {
    const host = document.createElement('div');
    Object.assign(host.style, { position: 'fixed', left: '0', top: '0', zIndex: '-1' });
    document.body.appendChild(host);
    stage = { host, view: new GameView(host, 'high', f.minigame), id: f.minigame };
  }
  const { host, view } = stage;
  view.setGraphics(f.quality ?? 'high');
  host.style.width = `${width}px`;
  host.style.height = `${height}px`;
  const session = new LocalSession(
    buildRoster(f.you === false ? null : 'Eu', f.count ?? 5, presetLook(0)),
    { pool: [f.minigame], rounds: { ...suggestedPlan().rounds, [f.minigame]: 1 } },
    { seed: String(f.seed ?? 7) },
  );
  view.reset(session, false);
  await new Promise((r) => setTimeout(r, 2500));
  const cells: HTMLCanvasElement[] = [];
  const dt = 1 / hz;
  let began = -1;
  const shots = [...f.at];
  for (let t = 0; t < limit && shots.length > 0; t += dt) {
    const events = session.advance(dt, () => ({ moveX: 0, moveZ: 0, aim: null, tilt: -0.2, action: false, push: false }));
    view.handle(events, session);
    if (f.run?.(session, view, t) && began < 0) began = t;
    if (!f.run && began < 0) began = 0;
    view.render(session, dt);
    if (began >= 0 && t - began >= shots[0]! - 1e-6) {
      const now = shots.shift()!;
      const inner = view as unknown as { composer: { render(dt: number): void }; camera: THREE.PerspectiveCamera };
      if (f.camera) {
        f.camera(view.camera, view, now);
        view.camera.updateProjectionMatrix();
        view.camera.updateMatrixWorld();
      }
      inner.composer.render(0);
      cells.push(copy(view.canvas, now.toFixed(2)));
    }
  }
  show(cells, f.columns ?? 4);
  return `${cells.length} fotos, começou em ${began.toFixed(2)}`;
}
