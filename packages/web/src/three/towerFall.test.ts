import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { LINHA } from '@juns/engine';
import { buildRig } from './body';
import { Ragdoll } from './ragdoll';
import { nudgeOff, throwOff } from './towerFall';
import { NEST_Y, STANCE } from './yard';

/** Derruba o atirador e devolve quando chegou ao chão e a maior altura do quadril acima da guarita. */
function fall(hz: number): { landed: number; top: number; far: number } {
  const root = new THREE.Object3D();
  const rig = buildRig();
  root.add(rig.root);
  root.position.set(LINHA.EYE.x, NEST_Y, LINHA.EYE.z - STANCE);
  const doll = new Ragdoll(root, rig, new THREE.Vector3(0, 0.4, 1.2));
  throwOff(doll);
  let top = 0;
  for (let t = 0; t < 6; t += 1 / hz) {
    doll.step(1 / hz);
    if (t > 0.7) nudgeOff(doll, 1 / hz);
    const hip = doll.point('hipL');
    top = Math.max(top, hip.y - NEST_Y);
    if (hip.y < 0.7) return { landed: t, top, far: Math.hypot(hip.x, hip.z - LINHA.EYE.z) };
  }
  return { landed: Infinity, top, far: Infinity };
}

describe('queda da torre', () => {
  it.each([24, 30, 60, 120, 144, 165, 240, 300, 500])('a %i quadros por segundo, o corpo cai em frente à torre', (hz) => {
    for (let i = 0; i < 4; i++) {
      const { landed, top, far } = fall(hz);
      expect(landed).toBeLessThan(2.3);
      expect(top).toBeLessThan(2.2);
      expect(far).toBeLessThan(9);
    }
  });
});
