import { useEffect, useRef } from 'react';
import type { Game } from '../game/game';
import { INFO } from '../game/minigames';
import { useHud, type HudPlayer } from '../store';
import { Controls } from './Controls';

const byColor = (p: HudPlayer) => ({ '--c': p.color }) as React.CSSProperties;

/** Os três primeiros, com o campeão no meio. */
function Podium({ table }: { table: HudPlayer[] }) {
  const steps = [table[1], table[0], table[2]];
  return (
    <ol className="podium">
      {steps.map(
        (p) =>
          p && (
            <li key={p.id} className={`step step-${p.place}${p.you ? ' you' : ''}`} style={byColor(p)}>
              <span className="step-name">{p.name}</span>
              <div className="step-block">
                <strong>{p.place}º</strong>
                <span>{p.xp} XP</span>
              </div>
            </li>
          ),
      )}
    </ol>
  );
}

function Ranking({ table, most }: { table: HudPlayer[]; most: number }) {
  return (
    <ol className="table">
      {table.map((p) => (
        <li key={p.id} className={p.you ? 'you' : ''} style={byColor(p)}>
          <span className="table-place">{p.place}º</span>
          <span className="table-name">{p.name}</span>
          <span className="gained">{p.gained > 0 ? `+${p.gained}` : ''}</span>
          <strong>{p.xp}</strong>
          <span className="bar" aria-hidden="true">
            <i style={{ width: `${(100 * (p.xp - p.gained)) / most}%` }} />
            <b style={{ width: `${(100 * p.gained) / most}%` }} />
          </span>
        </li>
      ))}
    </ol>
  );
}

export function ResultScreen({ game }: { game: Game }) {
  const players = useHud((s) => s.players);
  const final = useHud((s) => s.screen === 'final');
  const round = useHud((s) => s.round);
  const total = useHud((s) => s.totalRounds);
  const minigame = useHud((s) => s.minigame);
  const room = useHud((s) => s.room);
  const waiting = room !== null && !room.host;
  const primary = useRef<HTMLButtonElement>(null);
  useEffect(() => primary.current?.focus(), []);
  const table = [...players].sort((a, b) => a.place - b.place);
  const champion = table[0];
  if (!champion) return null;
  const winner = players.find((p) => p.roundPlace === 1);
  const most = Math.max(1, champion.xp);
  const title = final
    ? champion.you
      ? 'Você venceu a partida!'
      : `${champion.name} venceu a partida`
    : winner?.you
      ? `Você venceu ${INFO[minigame].name}`
      : `${winner?.name ?? 'Ninguém'} venceu ${INFO[minigame].name}`;
  return (
    <div className="veil side">
      <section className="plate result" aria-labelledby="result-title">
        <h2 id="result-title">{title}</h2>
        {final && <Podium table={table} />}
        {final ? table.length > 3 && <Ranking table={table.slice(3)} most={most} /> : <Ranking table={table} most={most} />}
        <div className="actions">
          {waiting ? (
            <p className="waiting" role="status">
              {room.reconnecting ? 'Reconectando…' : 'Esperando o anfitrião continuar'}
            </p>
          ) : (
            <button ref={primary} className="push" onClick={() => (final ? game.rematch() : game.nextRound())}>
              {final ? 'Jogar de novo' : `Ir para a rodada ${round + 1} de ${total}`}
            </button>
          )}
          {room?.host ? (
            <button className="plain" onClick={() => game.backToLobby()}>
              Voltar à sala
            </button>
          ) : (
            <button className="plain" onClick={() => game.toMenu()}>
              {room ? 'Sair da sala' : 'Voltar ao menu'}
            </button>
          )}
        </div>
      </section>
    </div>
  );
}

export function PauseScreen({ game }: { game: Game }) {
  const touch = useHud((s) => s.touch);
  const room = useHud((s) => s.room);
  const minigame = useHud((s) => s.minigame);
  const primary = useRef<HTMLButtonElement>(null);
  useEffect(() => primary.current?.focus(), []);
  return (
    <div className="veil">
      <section className="plate result" aria-labelledby="pause-title">
        <h2 id="pause-title">{room ? `Sala ${room.code}` : 'Pausado'}</h2>
        {room && <p className="small">A partida continua enquanto este aviso está aberto.</p>}
        <p>{INFO[minigame].rule}</p>
        <Controls minigame={minigame} touch={touch} />
        <div className="actions">
          <button ref={primary} className="push" onClick={() => game.togglePause()}>
            Continuar
          </button>
          <button className="plain" onClick={() => game.toMenu()}>
            {room ? (room.host ? 'Fechar sala' : 'Sair da sala') : 'Voltar ao menu'}
          </button>
        </div>
      </section>
    </div>
  );
}
