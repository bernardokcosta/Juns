import type { Rank, Veyvox } from './veyvox';

/** O Veyvox mostra o jogo dentro da página dele. */
export const insideVeyvox = (): boolean => window.parent !== window;

/**
 * Abre o caminho até o Veyvox. O `veyvox.js` é do servidor, que o põe ao lado da página, e não dos pedaços de código
 * deste pacote; fora do Veyvox ele não existe. Por isso o endereço sai da página, e só quando o jogo abre.
 */
export async function openVeyvox(): Promise<Veyvox> {
  const address = new URL('./veyvox.js', document.baseURI).href;
  const { open } = (await import(/* @vite-ignore */ address)) as typeof import('./veyvox');
  const veyvox = await open();
  if (!veyvox) throw new Error('esta página não está dentro do Veyvox');
  return veyvox;
}

export interface RankingEntry {
  rank: number | null;
  name: string;
  userId: string;
  xp: number;
}

const entryOf = ({ rank, totalXp, user }: Rank): RankingEntry => ({
  rank,
  name: user.nickname ?? user.displayName,
  userId: user.userId,
  xp: totalXp,
});

/** Os primeiros do servidor e, se não estiver entre eles, a própria pessoa no fim. */
export async function readRanking(veyvox: Pick<Veyvox, 'ranking'>, limit: number): Promise<RankingEntry[]> {
  const page = await veyvox.ranking({ limit });
  const entries = page.entries.map(entryOf);
  if (page.me.totalXp > 0 && !entries.some((e) => e.userId === page.me.user.userId)) entries.push(entryOf(page.me));
  return entries;
}
