import { MINIGAME_IDS, suggestedPlan } from '@juns/engine';
import { cleanName } from '../net/protocol';
import { GRAPHICS, type Graphics } from '../three/quality';
import { packLook, readLook, type Look } from './look';
import { readPlan, type MatchPlan } from './plan';
import { recall, remember } from './storage';

/** Escolhas guardadas neste navegador. */
export function savedCount(): number {
  const n = Number(recall('count'));
  return n >= 2 && n <= 6 ? n : 4;
}
export function savedPlan(): MatchPlan {
  try {
    const saved = JSON.parse(recall('plan') ?? 'null') as MatchPlan | null;
    const plan = readPlan(saved);
    if (!saved || !plan) return suggestedPlan();
    // Minijogo que ainda não existia quando a escolha foi guardada: entra marcado.
    const fresh = MINIGAME_IDS.filter((id) => !(id in saved.rounds));
    return plan.pool.length > 1 ? { ...plan, pool: MINIGAME_IDS.filter((id) => plan.pool.includes(id) || fresh.includes(id)) } : plan;
  } catch {
    return suggestedPlan();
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
/** Velocidade da mira, de 0 a 1. O meio é o normal; as pontas, um quarto e o quádruplo. */
export function savedAimSpeed(): number {
  const n = Number(recall('aim') ?? 0.5);
  return n >= 0 && n <= 1 ? n : 0.5;
}
export const aimFactor = (speed: number): number => 4 ** (speed * 2 - 1);
export function savedMuted(): boolean {
  return recall('muted') === '1';
}
/** Nulo até a pessoa montar o próprio personagem. */
export function savedLook(): Look | null {
  try {
    return readLook(JSON.parse(recall('look') ?? 'null'));
  } catch {
    return null;
  }
}
export function saveLook(look: Look): void {
  remember('look', JSON.stringify(packLook(look)));
}
export function savePlan(plan: MatchPlan): void {
  remember('plan', JSON.stringify(plan));
}
export function saveCount(count: number): void {
  remember('count', String(count));
}
