import { cleanName } from '../net/protocol';
import { GRAPHICS, type Graphics } from '../three/quality';
import { DEFAULT_PLAN, readPlan, type MatchPlan } from './plan';
import { recall, remember } from './storage';

/** Escolhas guardadas neste navegador. */
export function savedCount(): number {
  const n = Number(recall('count'));
  return n >= 2 && n <= 6 ? n : 4;
}
export function savedPlan(): MatchPlan {
  try {
    return readPlan(JSON.parse(recall('plan') ?? 'null')) ?? DEFAULT_PLAN;
  } catch {
    return DEFAULT_PLAN;
  }
}
export function savedName(fallback: string): string {
  return cleanName(recall('name'), '') || fallback;
}
export function savedGraphics(): Graphics {
  return GRAPHICS.find((g) => g === recall('graphics')) ?? 'auto';
}
export function savedVolume(): number {
  const n = Number(recall('volume') ?? 1);
  return n >= 0 && n <= 1 ? n : 1;
}
export function savedMuted(): boolean {
  return recall('muted') === '1';
}
export function savePlan(plan: MatchPlan): void {
  remember('plan', JSON.stringify(plan));
}
export function saveCount(count: number): void {
  remember('count', String(count));
}
