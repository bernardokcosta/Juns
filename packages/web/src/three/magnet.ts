import * as THREE from 'three';
import { box, merge, type Kit } from './kit';

/** Parado, o ímã fica acima do enquadramento: só a luz vermelha dele aparece no chão. */
export const MAGNET_REST_Y = 9.5;

export type MagnetMode = 'idle' | 'watch' | 'on' | 'carry';

export class MagnetView {
  readonly root = new THREE.Group();
  readonly at = new THREE.Vector3(0, MAGNET_REST_Y, 0);
  readonly swing = new THREE.Quaternion();
  readonly flash = new THREE.PointLight(0x9fd0ff, 0, 16, 1.7);
  private readonly spot = new THREE.SpotLight(0xff2a14, 0, 16, 0.2, 0.55, 1.2);
  private readonly beam: THREE.Mesh;
  private readonly beamMaterial: THREE.ShaderMaterial;
  private readonly coil = new THREE.MeshBasicMaterial({ color: 0x120c0a });
  private readonly body: THREE.Group;
  private readonly last = new THREE.Vector3();
  private readonly cable: THREE.Mesh;
  private tiltX = 0;
  private tiltZ = 0;
  private power = 0;
  private glow = 0;

  constructor(kit: Kit, scene: THREE.Object3D) {
    this.body = new THREE.Group();
    this.root.add(this.body);
    // Menor que isso não assusta; maior que isso esconde a vítima.
    this.body.scale.setScalar(0.74);
    const add = (geometry: THREE.BufferGeometry, material: THREE.Material) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = mesh.receiveShadow = true;
      this.body.add(mesh);
      return mesh;
    };
    const profile = [[1.28, 0], [1.42, 0.03], [1.42, 0.3], [1.3, 0.4], [0.7, 0.52], [0.52, 0.7], [0.001, 0.72]].map(([x, y]) => new THREE.Vector2(x, y));
    add(new THREE.LatheGeometry(profile, 44), kit.paintOf(0x4b2a20, 0.8, 0.5));
    add(new THREE.CylinderGeometry(1.29, 1.29, 0.1, 44).translate(0, 0, 0), kit.steel);
    add(new THREE.TorusGeometry(0.85, 0.09, 10, 44).rotateX(Math.PI / 2).translate(0, -0.05, 0), this.coil).castShadow = false;
    const iron: THREE.BufferGeometry[] = [new THREE.CylinderGeometry(0.2, 0.28, 0.34, 16).translate(0, 0.86, 0)];
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      iron.push(new THREE.CylinderGeometry(0.05, 0.05, 0.08, 6).translate(Math.sin(a) * 1.16, 0.47, Math.cos(a) * 1.16));
    }
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const from = new THREE.Vector3(Math.sin(a) * 1, 0.46, Math.cos(a) * 1);
      const to = new THREE.Vector3(0, 1.9, 0);
      iron.push(box(0.17, 0.2, 0.17, from.x, from.y, from.z));
      const direction = to.clone().sub(from).normalize();
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction);
      for (let l = 0; l < 10; l++) {
        const p = from.clone().lerp(to, (l + 0.5) / 10);
        iron.push(new THREE.TorusGeometry(0.066, 0.022, 6, 12).scale(0.75, 1.4, 1).rotateY((l % 2) * (Math.PI / 2)).applyQuaternion(q).translate(p.x, p.y, p.z));
      }
    }
    add(merge(iron), kit.darkSteel);

    this.beamMaterial = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: { power: { value: 0 } },
      vertexShader: `varying vec2 vUv; varying vec3 vN, vV; void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position,1.0);
        vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying vec2 vUv; varying vec3 vN, vV; uniform float power;
        void main(){ float edge = pow(abs(dot(normalize(vN), normalize(vV))), 2.2);
        gl_FragColor = vec4(1.0, 0.11, 0.05, edge * power * (0.35 + 0.65 * vUv.y)); }`,
    });
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 1.5, MAGNET_REST_Y, 40, 1, true).translate(0, MAGNET_REST_Y / 2, 0), this.beamMaterial);
    this.spot.position.set(0, MAGNET_REST_Y, 0);
    this.cable = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 12, 8).translate(0, 6, 0), kit.darkSteel);
    // Fora de `root`, que some no teto: uma luz a menos na cena refaz todos os materiais, bem na hora do ataque.
    scene.add(this.root, this.beam, this.spot, this.spot.target, this.cable, this.flash);
  }

  /** `focus` é quem está com o peso; a luz persegue a pessoa com um pouco de atraso. */
  update(dt: number, mode: MagnetMode, focus: THREE.Vector3 | null, dread: number, time: number): void {
    const vx = dt > 0 ? (this.at.x - this.last.x) / dt : 0;
    const vz = dt > 0 ? (this.at.z - this.last.z) / dt : 0;
    this.last.copy(this.at);
    const k = Math.min(1, dt * 6);
    this.tiltX += (THREE.MathUtils.clamp(vz * 0.035, -0.42, 0.42) - this.tiltX) * k;
    this.tiltZ += (THREE.MathUtils.clamp(-vx * 0.035, -0.42, 0.42) - this.tiltZ) * k;
    this.swing.setFromEuler(new THREE.Euler(this.tiltX, 0, this.tiltZ));
    const on = mode === 'on' || mode === 'carry';
    this.power += ((mode === 'on' ? 1 : mode === 'carry' ? 0.55 : 0) - this.power) * Math.min(1, dt * 20);
    const rattle = mode === 'on' ? 0.035 : 0;
    this.root.position.set(this.at.x + Math.sin(time * 83) * rattle, this.at.y, this.at.z + Math.cos(time * 71) * rattle);
    this.root.quaternion.copy(this.swing);
    this.root.visible = this.at.y < MAGNET_REST_Y - 0.2 || on;
    this.cable.visible = this.root.visible;
    this.cable.position.copy(this.root.position).add(new THREE.Vector3(0, 1.44, 0).applyQuaternion(this.swing));

    const crackle = 0.7 + Math.random() * 0.3;
    const p = this.power * crackle;
    this.coil.color.setRGB(0.08 + p * 3, 0.05 + p * 5, 0.04 + p * 9);
    this.flash.intensity = p * 190;
    this.flash.position.set(0, -0.52, 0).applyQuaternion(this.swing).add(this.root.position);

    const watching = focus !== null && !on;
    // Pulsa cada vez mais rápido, como um coração.
    const beat = 0.72 + 0.28 * Math.sin(time * (5 + dread * dread * 22));
    this.glow += ((watching ? 0.45 + dread * 0.55 : 0) - this.glow) * Math.min(1, dt * 7);
    if (focus) {
      const follow = Math.min(1, dt * 11);
      this.beam.position.x += (focus.x - this.beam.position.x) * follow;
      this.beam.position.z += (focus.z - this.beam.position.z) * follow;
    }
    this.spot.position.set(this.beam.position.x, MAGNET_REST_Y, this.beam.position.z);
    this.spot.target.position.set(this.beam.position.x, 0, this.beam.position.z);
    this.spot.intensity = this.glow * beat * 520;
    this.beam.visible = this.glow > 0.02;
    this.beamMaterial.uniforms.power!.value = this.glow * beat * 0.2;
  }
}
