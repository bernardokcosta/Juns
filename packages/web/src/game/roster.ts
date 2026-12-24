export interface Contestant {
  id: string;
  name: string;
  color: string;
  hat: number;
  you: boolean;
  /** Controlado pelo computador. Muda no meio da partida se alguém cair. */
  bot: boolean;
}

export const COLORS = ['#e04a32', '#2f86d6', '#f3b61f', '#43a860', '#9157cf', '#ef7fa9'];
export const NAME_LENGTH = 14;
const BOT_NAMES = ['Biela', 'Arruela', 'Ferrugem', 'Rebimboca', 'Parafuso', 'Manivela', 'Porca', 'Solda'];

/** Cada lugar tem cor e chapéu próprios. */
export function contestant(id: string, name: string, seat: number, bot: boolean, you: boolean): Contestant {
  return { id, name, color: COLORS[seat % COLORS.length]!, hat: seat, bot, you };
}

export function botNames(taken: readonly string[] = []): string[] {
  const used = new Set(taken.map((n) => n.toLowerCase()));
  return BOT_NAMES.filter((n) => !used.has(n.toLowerCase())).sort(() => Math.random() - 0.5);
}

export function buildRoster(yourName: string | null, count: number): Contestant[] {
  const names = botNames(yourName ? [yourName] : []);
  return Array.from({ length: count }, (_, i) =>
    i === 0 && yourName !== null
      ? contestant('voce', yourName, i, false, true)
      : contestant(`bot-${i}`, names[i]!, i, true, false),
  );
}
