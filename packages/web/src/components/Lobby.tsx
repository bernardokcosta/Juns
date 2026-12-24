import { useState } from 'react';
import type { Game } from '../game/game';
import type { MatchPlan } from '../game/plan';
import { COLORS } from '../game/roster';
import { saveCount, savePlan } from '../game/settings';
import { useHud } from '../store';
import { CountPicker } from './CountPicker';
import { planText, PoolPicker, RoundsPicker } from './PlanPicker';

function inviteLink(code: string): string {
  return `${location.origin}${location.pathname}#sala=${code}`;
}

export function Lobby({ game }: { game: Game }) {
  const room = useHud((s) => s.room);
  const [copied, setCopied] = useState<'yes' | 'no' | null>(null);
  if (!room) return null;
  const host = room.members.find((m) => m.id === room.hostId);
  const hostName = host?.name ?? 'o anfitrião';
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
          <h2 id="lobby-title">{room.host ? 'Monte a partida' : `${hostName} está montando a partida`}</h2>
          <PoolPicker plan={room.plan} onPlan={room.host ? change : undefined} />
        </div>
        <div className="board-side">
          <div className="code-row">
            <div>
              <h3>Sala</h3>
              <p className="code">{room.code}</p>
            </div>
            <button className="push steel small-push" onClick={() => void copy()}>
              {copied === 'yes' ? 'Convite copiado' : 'Copiar convite'}
            </button>
          </div>
          {copied === 'no' && <p className="warning">O navegador não deixou copiar. Passe o código da sala para seus amigos.</p>}
          <ul className="people">
            {room.members.map((m) => (
              <li key={m.id} style={{ '--c': COLORS[m.seat] } as React.CSSProperties}>
                <span className="swatch" />
                <span className="table-name">{m.name}</span>
                <span className="role">
                  {[m.id === room.youId && 'você', m.id === room.hostId && 'anfitrião'].filter(Boolean).join(', ')}
                </span>
              </li>
            ))}
            {bots > 0 && (
              <li className="bots">
                <span className="swatch" />
                <span>{bots === 1 ? 'Mais 1 bot' : `Mais ${bots} bots`}</span>
              </li>
            )}
          </ul>
          {room.host && (
            <>
              <CountPicker
                count={room.count}
                least={room.members.length}
                onPick={(n) => {
                  saveCount(n);
                  game.setRoomCount(n);
                }}
              />
              <RoundsPicker plan={room.plan} onPlan={change} />
            </>
          )}
          <p className="small">{planText(room.plan)}. A colocação em cada uma vale XP.</p>
          <div className="actions stack">
            {room.host ? (
              <button className="push" onClick={() => game.startRoom()}>
                Começar partida
              </button>
            ) : (
              <p className="waiting" role="status">
                {room.reconnecting ? 'Reconectando…' : `Esperando ${hostName} começar`}
              </p>
            )}
            <button className="plain" onClick={() => game.toMenu()}>
              {room.host ? 'Fechar sala' : 'Sair da sala'}
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
