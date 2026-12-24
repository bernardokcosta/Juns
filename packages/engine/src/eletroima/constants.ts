/** Medidas em metros e segundos. O desenho usa os mesmos números da simulação. */

export const ARENA_RADIUS = 8.6;
export const PLAYER_RADIUS = 0.46;
export const POST_RADIUS = 0.16;
export const HOLD_DISTANCE = 0.62;

export const WALK_SPEED = 5.4;
/** Cada peça grudada tira esta fração da velocidade. */
export const METAL_SLOWDOWN = 0.065;
export const MAX_STUCK = 6;
/** Quanto cada peça aumenta o arrasto do ímã. */
export const METAL_PULL = 0.23;
export const SCRAP_PER_PLAYER = 1.1;

export const PICKUP_RANGE = 1.25;
export const GRAB_RANGE = 1.3;
export const SHOVE_RANGE = 1.55;
export const SHOVE_COOLDOWN = 0.85;
export const SHOVE_KNOCKBACK = 8.5;
export const THROW_SPEED = 13.5;
export const THROW_ASSIST_RAD = 0.2;
export const THROW_ASSIST_RANGE = 10;

export const INTRO_SECONDS = 3;
export const AIM_SECONDS = 2;
/** Nos últimos instantes da mira o ímã para de seguir o alvo. */
export const AIM_LOCK_SECONDS = 0.55;
export const PULL_SECONDS = 3;
export const DUMP_SECONDS = 2.6;
/** Momento, dentro do despejo, em que o ímã solta tudo no triturador. */
export const DUMP_RELEASE_AT = 1.15;
export const EMPTY_DUMP_SECONDS = 0.9;
export const OUTRO_SECONDS = 4.4;

export const MAGNET_REST_Y = 6.2;
export const MAGNET_PULL_Y = 3.5;
export const CATCH_RADIUS = 1.05;

export const CRUSHER = { x: 9.6, z: -9.4 } as const;

/** Onde o ímã espera enquanto a sucata cai. */
export const MAGNET_PARK = { x: 8.6, y: 3.4, z: -8.2 } as const;
/** Altura enquanto persegue o alvo, antes de travar e descer. */
export const MAGNET_AIM_Y = 5.2;

export const SCRAP_KINDS = 6;

export function scavengeSeconds(cycle: number): number {
  return Math.max(3.2, 5.6 - cycle * 0.35);
}

export function pullRadius(cycle: number): number {
  return Math.min(ARENA_RADIUS * 2, 5 + cycle * 0.3);
}

export function pullStrength(cycle: number): number {
  return 2.8 * (1 + cycle * 0.13);
}

/** Quanto do fôlego de segurar se gasta por segundo com o ímã ligado. */
export function gripDrain(metal: number, cycle: number): number {
  return (0.08 + metal * 0.05) * (1 + cycle * 0.09);
}

/** A partir daqui os postes somem mesmo sem ninguém morrer, para a rodada acabar. */
export const SUDDEN_DEATH_CYCLE = 9;
