import type { Ragdoll } from './ragdoll';
import { DOOR_Z, NEST_Y, PARAPET } from './yard';

/** Piso da guarita e os sacos de areia da frente. */
const NEST = [
  { x: 0, z: DOOR_Z - 1.75, halfX: 1.95, halfZ: 1.95, height: NEST_Y },
  { x: 0, z: DOOR_Z, halfX: 1.6, halfZ: 0.12, height: PARAPET },
] as const;

/** O empurrão que derruba o atirador: as mãos pegam no peito, e o tronco vai antes das pernas. */
export function throwOff(doll: Ragdoll): void {
  doll.solids = NEST;
  doll.shove(0.15, 3.9, 3.3);
  doll.shove(0, 1, 2.7, ['head', 'neck', 'shL', 'shR', 'elL', 'elR', 'wrL', 'wrR']);
}

/** Ficou enroscado nos sacos: um empurrão contínuo, sempre mais fraco que o peso, até cair. */
export function nudgeOff(doll: Ragdoll, dt: number): void {
  const hip = doll.point('hipL');
  if (hip.y > NEST_Y && hip.z < DOOR_Z + 0.6) doll.drive(0, 9, 21, dt);
}
