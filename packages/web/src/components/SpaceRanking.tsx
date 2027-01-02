import { useEffect, useRef, useState } from 'react';
import type { Game } from '../game/game';
import { useT } from '../i18n';
import { readRanking, type RankingEntry } from '../veyvox/bridge';

const TOP = 20;

/** O XP somado em todas as partidas deste servidor do Veyvox. */
export function SpaceRanking({ game, onClose }: { game: Game; onClose: () => void }) {
  const t = useT();
  const { call } = game;
  const [entries, setEntries] = useState<RankingEntry[] | 'failed' | null>(null);
  const close = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    close.current?.focus();
    let gone = false;
    if (call) readRanking(call, TOP).then(
      (list) => !gone && setEntries(list),
      () => !gone && setEntries('failed'),
    );
    return () => {
      gone = true;
    };
  }, [call]);

  const me = call?.user.id;
  const most = Array.isArray(entries) ? Math.max(1, ...entries.map((e) => e.xp)) : 1;
  return (
    <div className="veil" onKeyDown={(e) => e.code === 'Escape' && onClose()}>
      <section className="plate result" role="dialog" aria-modal="true" aria-labelledby="ranking-title">
        <h2 id="ranking-title">{t('ranking')}</h2>
        <p>{t('rankingHint')}</p>
        {entries === null && <p className="waiting" role="status">{t('loading')}</p>}
        {entries === 'failed' && <p className="warning" role="alert">{t('rankingFailed')}</p>}
        {Array.isArray(entries) &&
          (entries.length === 0 ? (
            <p className="waiting">{t('rankingEmpty')}</p>
          ) : (
            <ol className="table long-table">
              {entries.map((e) => (
                <li key={e.userId} className={e.userId === me ? 'you' : ''}>
                  <span className="table-place">{e.rank}</span>
                  <span className="table-name">{e.name}</span>
                  <span />
                  <strong>{e.xp}</strong>
                  <span className="bar" aria-hidden="true">
                    <i style={{ width: `${(100 * e.xp) / most}%` }} />
                  </span>
                </li>
              ))}
            </ol>
          ))}
        <div className="actions">
          <button ref={close} className="push steel" onClick={onClose}>
            {t('close')}
          </button>
        </div>
      </section>
    </div>
  );
}
