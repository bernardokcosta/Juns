import * as THREE from 'three';
import { merge, type Kit } from './kit';

const LINKS = 17;
const SPACING = 0.112;
export const BALL_RADIUS = 0.23;
const STEP = 1 / 90;

/** A coleira no pescoço, em relação ao osso. */
const WORN = new THREE.Vector3(0, 0.005, 0);

/** Coleira, corrente e bola de ferro. A corrente é uma corda simulada só no desenho. */
export class Weight {
  readonly root = new THREE.Group();
  readonly collar: THREE.Group;
  readonly ball: THREE.Mesh;
  /** Ponta de cima da corrente. */
  readonly neck = new THREE.Vector3();
  /** Quando preenchido, a bola está grudada ali em vez de no chão. */
  stuckTo: THREE.Vector3 | null = null;
  /** Velocidade com que a bola arrasta no chão, para o som. */
  dragSpeed = 0;
  private readonly links: THREE.InstancedMesh;
  private readonly points = Array.from({ length: LINKS + 1 }, () => new THREE.Vector3());
  private readonly before = Array.from({ length: LINKS + 1 }, () => new THREE.Vector3());
  private readonly anchor = new THREE.Vector3();
  private left = 0;

  constructor(kit: Kit) {
    const iron = new THREE.MeshStandardMaterial({ ...kit.steelMaps, color: 0x4a4743, metalness: 0.75, roughness: 0.8, bumpScale: 1.2 });
    const chain = new THREE.MeshStandardMaterial({ color: 0x8b8880, metalness: 0.9, roughness: 0.42 });
    this.ball = new THREE.Mesh(
      merge([
        new THREE.SphereGeometry(BALL_RADIUS, 28, 20),
        new THREE.CylinderGeometry(0.05, 0.065, 0.06, 12).translate(0, BALL_RADIUS, 0),
        new THREE.TorusGeometry(0.052, 0.016, 8, 16).translate(0, BALL_RADIUS + 0.06, 0),
      ]),
      iron,
    );
    this.ball.castShadow = this.ball.receiveShadow = true;
    this.links = new THREE.InstancedMesh(new THREE.TorusGeometry(0.046, 0.0145, 7, 14).scale(0.72, 1.55, 1), chain, LINKS);
    this.links.castShadow = true;
    this.links.frustumCulled = false;
    this.root.add(this.ball, this.links);

    this.collar = new THREE.Group();
    const band = new THREE.Mesh(
      merge([
        new THREE.CylinderGeometry(0.094, 0.1, 0.05, 26, 1, true).toNonIndexed(),
        new THREE.TorusGeometry(0.096, 0.009, 7, 26).rotateX(Math.PI / 2).translate(0, 0.025, 0),
        new THREE.TorusGeometry(0.101, 0.009, 7, 26).rotateX(Math.PI / 2).translate(0, -0.025, 0),
        new THREE.TorusGeometry(0.026, 0.008, 6, 14).translate(0, 0, -0.118),
      ]),
      chain.clone(),
    );
    (band.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
    band.castShadow = true;
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.016, 10, 8).translate(0, 0, 0.104), new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 0.3, 0.1) }));
    this.collar.add(band, lamp);
    this.collar.position.copy(WORN);
  }

  /** Recomeça pendurada em um ponto. */
  place(x: number, y: number, z: number): void {
    this.points.forEach((p, i) => p.set(x, Math.max(BALL_RADIUS, y - i * SPACING), z - i * 0.02));
    this.before.forEach((p, i) => p.copy(this.points[i]!));
    this.anchor.set(x, y, z);
    this.neck.copy(this.anchor);
    this.stuckTo = null;
  }

  update(dt: number): void {
    const end = this.points[LINKS]!;
    const was = end.clone();
    // Ao trocar de dono a ponta corre até o pescoço novo em vez de saltar.
    this.anchor.lerp(this.neck, 1 - Math.exp(-dt * 30));
    this.collar.position.lerp(WORN, 1 - Math.exp(-dt * 24));
    // Vem aberta e fecha no pescoço.
    this.collar.scale.setScalar(1 + Math.min(0.9, this.collar.position.distanceTo(WORN) * 2.2));
    this.left = Math.min(0.1, this.left + dt);
    while (this.left >= STEP) {
      this.left -= STEP;
      this.simulate();
    }
    this.dragSpeed = dt > 0 && end.y < BALL_RADIUS + 0.06 ? Math.hypot(end.x - was.x, end.z - was.z) / dt : 0;

    const up = new THREE.Vector3(0, 1, 0);
    const m = new THREE.Matrix4();
    const one = new THREE.Vector3(1, 1, 1);
    for (let i = 0; i < LINKS; i++) {
      const a = this.points[i]!;
      const b = this.points[i + 1]!;
      const d = b.clone().sub(a);
      const q = new THREE.Quaternion().setFromUnitVectors(up, d.lengthSq() > 1e-9 ? d.normalize() : up);
      q.multiply(new THREE.Quaternion().setFromAxisAngle(up, (i % 2) * (Math.PI / 2) + 0.3));
      this.links.setMatrixAt(i, m.compose(a.clone().add(b).multiplyScalar(0.5), q, one));
    }
    this.links.instanceMatrix.needsUpdate = true;
    const last = this.points[LINKS - 1]!;
    this.ball.position.copy(end);
    this.ball.quaternion.setFromUnitVectors(up, last.clone().sub(end).normalize());
    // A argola fica na ponta da corrente, não o centro da bola.
    this.ball.position.addScaledVector(last.clone().sub(end).normalize(), -0.06);
  }

  private simulate(): void {
    const { points, before } = this;
    points.forEach((p, i) => {
      const b = before[i]!;
      const floor = i === LINKS ? BALL_RADIUS : 0.025;
      const grounded = p.y <= floor + 0.004;
      const keep = grounded ? (i === LINKS ? 0.86 : 0.7) : 0.985;
      const vx = (p.x - b.x) * keep;
      const vy = (p.y - b.y) * 0.985;
      const vz = (p.z - b.z) * keep;
      b.copy(p);
      p.x += vx;
      // A bola precisa parecer pesada: cai depressa e não voa atrás de quem corre.
      p.y += vy - (i === LINKS ? 45 : 11) * STEP * STEP;
      p.z += vz;
    });
    for (let n = 0; n < 14; n++) {
      points[0]!.copy(this.anchor);
      if (this.stuckTo) points[LINKS]!.lerp(this.stuckTo, 0.35);
      for (let i = 0; i < LINKS; i++) {
        const a = points[i]!;
        const b = points[i + 1]!;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dz = b.z - a.z;
        const d = Math.hypot(dx, dy, dz) || 1e-6;
        // Corrente só puxa: pode ficar frouxa.
        if (d <= SPACING) continue;
        // A bola pesa muito mais que os elos.
        const wa = i === 0 ? 0 : 1;
        const wb = i === LINKS - 1 ? (this.stuckTo ? 0 : 0.12) : 1;
        const k = (d - SPACING) / d / (wa + wb || 1);
        a.set(a.x + dx * k * wa, a.y + dy * k * wa, a.z + dz * k * wa);
        const lift = i === LINKS - 1 && !this.stuckTo ? 0.1 : 1;
        b.set(b.x - dx * k * wb, b.y - dy * k * wb * lift, b.z - dz * k * wb);
      }
      for (let i = 1; i <= LINKS; i++) {
        const floor = i === LINKS ? BALL_RADIUS : 0.025;
        if (points[i]!.y < floor) points[i]!.y = floor;
      }
    }
    // Esticada demais (pessoa correndo): a bola acompanha de vez.
    const end = points[LINKS]!;
    const reach = LINKS * SPACING;
    const dx = end.x - this.anchor.x;
    const dz = end.z - this.anchor.z;
    const dy = Math.min(reach, Math.abs(this.anchor.y - end.y));
    const flat = Math.sqrt(reach * reach - dy * dy);
    const far = Math.hypot(dx, dz);
    if (!this.stuckTo && far > flat) {
      end.x = this.anchor.x + (dx / far) * flat;
      end.z = this.anchor.z + (dz / far) * flat;
    }
  }
}
