import { tools } from './module';
import type { Block, LinhaState } from './types';

/** Quem está com o fuzil. */
export function shooterOf(state: LinhaState): number {
  return state.order[state.turn] ?? -1;
}

/** O que é a peça `k`: se deve queimar, e qual das aparências tem. */
export function itemAt(seed: number, k: number): { burn: boolean; look: number } {
  const code = tools.go.page_item(seed, k);
  return { burn: code >= 256, look: code % 256 };
}

/** Onde está o meio da peça `k`, com a esteira tendo andado `travel`. */
export const itemZ = (travel: number, k: number): number => tools.go.page_item_z(travel, k);

/** 0 a 1: a esteira está disparando? */
export const surgeAt = (t: number): number => tools.go.page_surge(t);

/** Metros por segundo da esteira. */
export const beltSpeed = (t: number): number => tools.go.page_belt_speed(t);

export const laneX = (index: number, count: number): number => tools.go.page_lane(index, count);

/** O trecho de `a` a `b` atravessa um bloco com folga `margin`? */
export function crosses(a: { x: number; z: number }, b: { x: number; z: number }, block: Block, margin: number): boolean {
  return tools.go.page_crosses(a.x, a.z, b.x, b.z, block.x, block.z, block.halfX, block.halfZ, margin) !== 0;
}
