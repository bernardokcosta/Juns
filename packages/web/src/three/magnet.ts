import * as THREE from 'three';
import { box, merge, type Kit } from './kit';

/** O eletroímã: disco esmaltado com bobina, pendurado por correntes. */
export class MagnetView {
  readonly root = new THREE.Group();
  /** Onde ficam os bonecos e a sucata capturados. */
  readonly load = new THREE.Group();
  readonly light = new THREE.PointLight(0x58c0ff, 0, 15, 1.6);
  private readonly cable: THREE.Mesh;
  private readonly coil = new THREE.MeshBasicMaterial({ color: 0x20445a });
  private readonly lamps = new THREE.MeshBasicMaterial({ color: 0x55ff99 });
  private readonly cone: THREE.Mesh;
  private readonly coneMaterial: THREE.ShaderMaterial;
  private readonly last = new THREE.Vector3();
  private swingX = 0;
  private swingZ = 0;
  private power = 0;

  constructor(kit: Kit, scene: THREE.Object3D) {
    const add = (geometry: THREE.BufferGeometry, material: THREE.Material) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = mesh.receiveShadow = true;
      this.root.add(mesh);
      return mesh;
    };
    const profile = [
      [0, 0.62],
      [0.42, 0.62],
      [0.48, 0.5],
      [1.18, 0.42],
      [1.36, 0.32],
      [1.42, 0.2],
      [1.42, 0.02],
      [1.3, 0.0],
    ].map(([x, y]) => new THREE.Vector2(x, y));
    add(new THREE.LatheGeometry(profile.reverse(), 44), kit.paintOf(0xc23e28, 0.7, 0.3));
    add(new THREE.CylinderGeometry(1.43, 1.43, 0.09, 44).translate(0, 0.11, 0), kit.hazardMaterial);
    add(new THREE.CylinderGeometry(1.3, 1.3, 0.12, 44).translate(0, -0.02, 0), kit.steel);
    add(new THREE.TorusGeometry(0.86, 0.1, 10, 44).rotateX(Math.PI / 2).translate(0, -0.08, 0), this.coil).castShadow = false;
    const bolts: THREE.BufferGeometry[] = [new THREE.CylinderGeometry(0.2, 0.26, 0.28, 16).translate(0, 0.74, 0)];
    const chains: THREE.BufferGeometry[] = [];
    const bulbs: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      bolts.push(new THREE.CylinderGeometry(0.055, 0.055, 0.08, 6).translate(Math.sin(a) * 1.05, 0.47, Math.cos(a) * 1.05));
    }
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const from = new THREE.Vector3(Math.sin(a) * 0.98, 0.45, Math.cos(a) * 0.98);
      const to = new THREE.Vector3(0, 1.75, 0);
      bolts.push(box(0.16, 0.2, 0.16, from.x, from.y, from.z));
      const links = 9;
      const direction = to.clone().sub(from).normalize();
      const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction);
      for (let l = 0; l < links; l++) {
        const p = from.clone().lerp(to, (l + 0.5) / links);
        const link = new THREE.TorusGeometry(0.07, 0.022, 6, 12).scale(0.75, 1.35, 1).rotateY((l % 2) * (Math.PI / 2));
        chains.push(link.applyQuaternion(turn).translate(p.x, p.y, p.z));
      }
      const b = a + Math.PI / 3;
      bulbs.push(new THREE.SphereGeometry(0.095, 12, 8).translate(Math.sin(b) * 1.24, 0.42, Math.cos(b) * 1.24));
    }
    add(merge(bolts), kit.darkSteel);
    add(merge(chains), kit.steel);
    add(new THREE.TorusGeometry(0.17, 0.05, 8, 18).translate(0, 1.88, 0), kit.darkSteel);
    add(merge(bulbs), this.lamps).castShadow = false;
    this.root.add(this.load);
    this.light.position.y = -0.9;
    this.root.add(this.light);

    this.coneMaterial = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: { time: { value: 0 }, power: { value: 0 } },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `varying vec2 vUv; uniform float time, power;
        void main(){ float bands = smoothstep(0.55, 1.0, fract(vUv.y * 5.0 - time * 2.4));
        float fade = smoothstep(0.0, 0.35, vUv.y);
        gl_FragColor = vec4(vec3(0.24, 0.68, 1.0), (bands * 0.12 + 0.03) * fade * power); }`,
    });
    this.cone = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 3.1, 1, 40, 1, true).translate(0, -0.5, 0), this.coneMaterial);
    this.root.add(this.cone);

    this.cable = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 1, 8).translate(0, 0.5, 0), kit.darkSteel);
    this.cable.castShadow = true;
    scene.add(this.root, this.cable);
  }

  update(dt: number, at: THREE.Vector3, anchor: THREE.Vector3, mode: 'idle' | 'aim' | 'lock' | 'pull' | 'carry', time: number): void {
    // Balanço: o disco atrasa em relação ao movimento.
    const vx = dt > 0 ? (at.x - this.last.x) / dt : 0;
    const vz = dt > 0 ? (at.z - this.last.z) / dt : 0;
    this.last.copy(at);
    const k = Math.min(1, dt * 5);
    this.swingX += (THREE.MathUtils.clamp(vz * 0.026, -0.3, 0.3) - this.swingX) * k;
    this.swingZ += (THREE.MathUtils.clamp(-vx * 0.026, -0.3, 0.3) - this.swingZ) * k;
    const on = mode === 'pull' || mode === 'carry';
    this.power += ((mode === 'pull' ? 1 : mode === 'carry' ? 0.35 : 0) - this.power) * Math.min(1, dt * 12);
    const shake = mode === 'pull' ? 0.03 : 0;
    this.root.position.set(at.x + Math.sin(time * 83) * shake, at.y + Math.sin(time * 1.6) * 0.05, at.z + Math.cos(time * 71) * shake);
    this.root.rotation.set(this.swingX, 0, this.swingZ);

    const flicker = 0.85 + Math.sin(time * 57) * 0.15;
    const p = this.power * flicker;
    this.coil.color.setRGB(0.12 + p * 1.4, 0.26 + p * 3.4, 0.34 + p * 6);
    this.light.intensity = p * 105;
    const blink = mode === 'aim' ? Math.sin(time * 16) > 0 : true;
    if (on) this.lamps.color.setRGB(0.8, 2.6, 5);
    else if (mode === 'lock') this.lamps.color.setRGB(5, 0.7, 0.3);
    else if (mode === 'aim') this.lamps.color.setRGB(blink ? 4.5 : 0.3, blink ? 2.6 : 0.2, 0.1);
    else this.lamps.color.setRGB(0.5, 1.9, 0.9);
    this.coneMaterial.uniforms.time!.value = time;
    this.coneMaterial.uniforms.power!.value = mode === 'pull' ? this.power : 0;
    this.cone.scale.y = Math.max(0.1, at.y);

    const hook = new THREE.Vector3(0, 1.95, 0).applyEuler(this.root.rotation).add(this.root.position);
    this.cable.position.copy(hook);
    const direction = anchor.clone().sub(hook);
    this.cable.scale.y = direction.length();
    this.cable.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize());
  }
}
