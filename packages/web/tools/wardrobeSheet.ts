import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { SHEET_COLUMNS, SHEET_PARTS } from '../src/components/Wardrobe';
import { PARTS, presetLook, type Look } from '../src/game/look';
import { castUnseen, Kit } from '../src/three/kit';
import { Person, PERSON_SCALE } from '../src/three/person';

/**
 * Folha com a foto de cada peça do vestiário (`src/assets/wardrobe.webp`).
 * Mudou uma peça ou a quantidade delas? Com o servidor de desenvolvimento aberto, no console:
 * `(await import('/tools/wardrobeSheet.ts')).wardrobeSheet()` devolve a imagem.
 */
const SIZE = 168;

type Pictured = (typeof SHEET_PARTS)[number];
const plain: Look = { ...presetLook(0), build: 1, tone: 1, outfit: 0, main: 1, trim: 7, gloves: 1, gloveColor: 16, bootColor: 0, hat: 0, hatColor: 2, mask: 0, maskColor: 17, extra: 0, print: 7 };
const over: Partial<Record<Pictured, Partial<Look>>> = {
  build: { outfit: 6, main: 2, trim: 13 },
  outfit: { main: 4, trim: 1, gloves: 0 },
  gloves: { outfit: 8, main: 1, trim: 0, gloveColor: 16 },
  mask: { outfit: 8, main: 1 },
  hat: { outfit: 8, main: 1 },
  extra: { outfit: 8, main: 1, trim: 0 },
  print: { outfit: 8, main: 1, trim: 0 },
};
/** Altura do olhar, tamanho do quadro em metros, giro do corpo e deslocamento lateral. */
const shots: Record<Pictured, readonly [number, number, number, number]> = {
  build: [1.2, 1.36, 0.25, 0],
  outfit: [1.2, 1.2, 0.4, 0],
  gloves: [0.86, 0.5, 0.75, 0.2],
  hat: [1.7, 0.56, 0.55, 0],
  mask: [1.63, 0.46, 0.5, 0.01],
  extra: [1.2, 0.86, Math.PI - 0.45, 0],
  print: [1.29, 0.42, Math.PI, 0],
};

export async function wardrobeSheet(): Promise<Blob> {
  const frames = SHEET_PARTS.flatMap((part) => Array.from({ length: PARTS[part] }, (_, i) => [part, i] as const));
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(2);
  renderer.setSize(SIZE, SIZE);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  castUnseen(renderer);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x15130f);
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.42;
  const key = new THREE.DirectionalLight(0xffe6c4, 2.9);
  key.position.set(1.6, 3.4, 3);
  key.castShadow = true;
  key.shadow.mapSize.setScalar(1024);
  key.shadow.normalBias = 0.02;
  Object.assign(key.shadow.camera, { left: -1.4, right: 1.4, top: 2.2, bottom: -2.2 });
  const rim = new THREE.DirectionalLight(0xff7038, 1.6);
  rim.position.set(-3, 1.6, -2);
  scene.add(key, rim, new THREE.HemisphereLight(0xaab4bd, 0x40362c, 0.6));
  const camera = new THREE.PerspectiveCamera(20, 1, 0.1, 30);
  const kit = new Kit();
  const sheet = document.createElement('canvas');
  sheet.width = SHEET_COLUMNS * SIZE;
  sheet.height = Math.ceil(frames.length / SHEET_COLUMNS) * SIZE;
  const g = sheet.getContext('2d')!;
  frames.forEach(([part, i], n) => {
    const person = new Person(kit, { ...plain, ...over[part], [part]: i }, { color: '#a8402c', number: 1 });
    const [y, span, yaw, x] = shots[part];
    person.root.rotation.y = yaw;
    for (let k = 0; k < 40; k++) person.update(1 / 30, { speed: 0, action: 'free', holding: false, fear: 0, lunging: false, tired: false, stunned: false });
    scene.add(person.root);
    const far = (span * PERSON_SCALE) / 2 / Math.tan((10 * Math.PI) / 180);
    camera.position.set(x * PERSON_SCALE, (y + 0.02) * PERSON_SCALE + far * 0.04, far);
    camera.lookAt(x * PERSON_SCALE, y * PERSON_SCALE, 0);
    renderer.render(scene, camera);
    g.drawImage(renderer.domElement, (n % SHEET_COLUMNS) * SIZE, Math.floor(n / SHEET_COLUMNS) * SIZE, SIZE, SIZE);
    scene.remove(person.root);
    person.dispose();
  });
  renderer.dispose();
  return new Promise((done) => sheet.toBlob((blob) => done(blob!), 'image/webp', 0.86));
}
