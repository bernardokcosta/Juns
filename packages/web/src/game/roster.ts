import { t } from '../i18n';
import { presetLook, type Look } from './look';

export interface Contestant {
  id: string;
  name: string;
  color: string;
  seat: number;
  look: Look;
  you: boolean;
  /** Controlado pelo computador. Muda no meio da partida se alguém cair. */
  bot: boolean;
}

export const COLORS = ['#a8402c', '#3f6f96', '#b98a2e', '#4f7d4a', '#77558f', '#a39a86'];
export const NAME_LENGTH = 14;

/** Cada lugar tem cor própria, usada no nome e no número das costas. */
export function contestant(id: string, name: string, seat: number, bot: boolean, you: boolean, look: Look = presetLook(seat)): Contestant {
  return { id, name, color: COLORS[seat % COLORS.length]!, seat, look, bot, you };
}

/** Nomes para os bots, no idioma desta página. O mesmo `turn` dá os mesmos, na mesma ordem. */
export function botNames(taken: readonly string[], turn: number): string[] {
  const all = t('botNames').split(',');
  const from = (turn * 3) % all.length;
  const used = new Set(taken.map((n) => n.toLowerCase()));
  return [...all.slice(from), ...all.slice(0, from)].filter((n) => !used.has(n.toLowerCase()));
}

export function buildRoster(yourName: string | null, count: number, look?: Look | null): Contestant[] {
  const names = botNames(yourName ? [yourName] : [], Math.floor(Math.random() * 100));
  return Array.from({ length: count }, (_, i) =>
    i === 0 && yourName !== null
      ? contestant('voce', yourName, i, false, true, look ?? undefined)
      : contestant(`bot-${i}`, names[i]!, i, true, false),
  );
}
