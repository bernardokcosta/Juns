import { useState } from 'react';
import type { Game } from '../game/game';
import type { MatchPlan } from '../game/plan';
import { COLORS } from '../game/roster';
import { saveCount, savePlan } from '../game/settings';
import { useT } from '../i18n';
import { useHud } from '../store';
import { CountPicker } from './CountPicker';
import { GamePicker } from './GamePicker';
import { SpaceRanking } from './SpaceRanking';
import { WardrobeButton } from './Wardrobe';

function inviteLink(code: string): string {
  return `${location.origin}${location.pathname}#sala=${code}`;
}

export function Lobby({ game }: { game: Game }) {
  const t = useT();
  const room = useHud((s) => s.room);
  const heir = useHud((s) => s.heir);
  const [copied, setCopied] = useState<'yes' | 'no' | null>(null);
  const [ranking, setRanking] = useState(false);
  if (!room) return null;
  const host = { name: room.members.find((m) => m.id === room.hostId)?.name ?? '' };
  const bots = Math.max(0, room.count - room.members.length);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(inviteLink(room.code));
      setCopied('yes');
    } catch {
      setCopied('no');
    }
  };
  const change = (plan: MatchPlan) => {
    savePlan(plan);
    game.setRoomPlan(plan);
  };

  return (
    <div className="board">
      <section className="plate board-plate" aria-labelledby="lobby-title">
        <div className="board-main">
          <h2 id="lobby-title">{room.host ? t('setupTitle') : t('hostBuilding', host)}</h2>
          <GamePicker plan={room.plan} onPlan={room.host ? change : undefined} />
        </div>
        <div className="board-side">
          {game.call ? (
            <>
              <h3>{t('room')}</h3>
              {heir !== null && (
                <p className="warning" role="status">
                  {t('hostChanged', { name: heir })}
                </p>
              )}
            </>
          ) : (
            <div className="code-row">
              <div>
                <h3>{t('room')}</h3>
                <p className="code" dir="ltr">{room.code}</p>
              </div>
              <button className="push steel small-push" onClick={() => void copy()}>
                {t(copied === 'yes' ? 'copied' : 'copyInvite')}
              </button>
            </div>
          )}
          {copied === 'no' && <p className="warning">{t('copyFailed')}</p>}
          <ul className="people">
            {room.members.map((m) => (
              <li key={m.id} style={{ '--c': COLORS[m.seat] } as React.CSSProperties}>
                <span className="swatch" />
                <span className="table-name">{m.name}</span>
                <span className="role">
                  {[m.id === room.youId && t('you'), m.id === room.hostId && t('host')].filter(Boolean).join(', ')}
                </span>
              </li>
            ))}
            {bots > 0 && (
              <li className="bots">
                <span className="swatch" />
                <span>{t('bots', { n: bots })}</span>
              </li>
            )}
          </ul>
          {game.call && <p className="small">{t('callHint')}</p>}
          {game.call ? (
            <div className="pair">
              <WardrobeButton game={game} />
              <button className="push steel small-push" type="button" onClick={() => setRanking(true)}>
                {t('ranking')}
              </button>
            </div>
          ) : (
            <WardrobeButton game={game} />
          )}
          {room.host && (
            <CountPicker
              count={room.count}
              least={room.members.length}
              onPick={(n) => {
                saveCount(n);
                game.setRoomCount(n);
              }}
            />
          )}
          {room.plan.pool.length > 1 && <p className="small">{t('onceHint')}</p>}
          <div className="actions stack">
            {room.host ? (
              <button className="push" onClick={() => game.startRoom()}>
                {t('start')}
              </button>
            ) : (
              <p className="waiting" role="status">
                {room.reconnecting ? t('reconnecting') : t('waitingStart', host)}
              </p>
            )}
            <button className="plain" onClick={() => game.toMenu()}>
              {t(room.host && !game.call ? 'closeRoom' : 'leaveRoom')}
            </button>
          </div>
        </div>
      </section>
      {ranking && <SpaceRanking game={game} onClose={() => setRanking(false)} />}
    </div>
  );
}
