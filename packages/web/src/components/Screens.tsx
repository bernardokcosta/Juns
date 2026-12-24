import { useEffect, useRef } from 'react';
import type { Game } from '../game/game';
import { INFO } from '../game/minigames';
import { useT } from '../i18n';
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
                <strong>{p.place}</strong>
                <span>{p.xp} XP</span>
              </div>
            </li>
          ),
      )}
    </ol>
  );
}

interface Score {
  total: (p: HudPlayer) => number;
  gained: (p: HudPlayer) => number;
}
const XP: Score = { total: (p) => p.xp, gained: (p) => p.gained };
const POINTS: Score = { total: (p) => p.points, gained: (p) => p.roundPoints };

function Ranking({ table, score, most }: { table: HudPlayer[]; score: Score; most: number }) {
  return (
    <ol className="table">
      {table.map((p) => (
        <li key={p.id} className={p.you ? 'you' : ''} style={byColor(p)}>
          <span className="table-place">{p.place}</span>
          <span className="table-name">{p.name}</span>
          <span className="gained">{score.gained(p) > 0 ? `+${score.gained(p)}` : ''}</span>
          <strong>{score.total(p)}</strong>
          <span className="bar" aria-hidden="true">
            <i style={{ width: `${(100 * (score.total(p) - score.gained(p))) / most}%` }} />
            <b style={{ width: `${(100 * score.gained(p)) / most}%` }} />
          </span>
        </li>
      ))}
    </ol>
  );
}

/** Um traço por minijogo da partida: os que já foram, o atual e os que faltam. */
function Track({ at, total }: { at: number; total: number }) {
  return (
    <div className="track" aria-hidden="true">
      {Array.from({ length: total }, (_, i) => (
        <i key={i} className={i < at ? 'past' : i === at ? 'now' : ''} />
      ))}
    </div>
  );
}

export function ResultScreen({ game }: { game: Game }) {
  const t = useT();
  const players = useHud((s) => s.players);
  const final = useHud((s) => s.screen === 'final');
  const closed = useHud((s) => s.closed);
  const spot = useHud((s) => s.game);
  const games = useHud((s) => s.games);
  const round = useHud((s) => s.round);
  const rounds = useHud((s) => s.rounds);
  const minigame = useHud((s) => s.minigame);
  const room = useHud((s) => s.room);
  const waiting = room !== null && !room.host;
  const primary = useRef<HTMLButtonElement>(null);
  useEffect(() => primary.current?.focus(), []);
  const table = [...players].sort((a, b) => a.place - b.place);
  const champion = table[0];
  if (!champion) return null;
  const winner = final ? champion : players.find((p) => (closed ? p.gamePlace : p.roundPlace) === 1);
  const score = closed ? XP : POINTS;
  const most = Math.max(1, ...players.map(score.total));
  const [yours, theirs] = final ? (['youWonMatch', 'wonMatch'] as const) : closed ? (['youWonGame', 'wonGame'] as const) : (['youWonRound', 'wonRound'] as const);
  const names = { name: winner?.name ?? '', game: t(INFO[minigame].name) };
  return (
    <div className="veil side">
      <section className="plate result" aria-labelledby="result-title">
        <h2 id="result-title">{t(winner?.you ? yours : theirs, names)}</h2>
        {!final && (
          <div className="progress">
            {games > 1 && <Track at={spot - 1} total={games} />}
            <p>
              {games > 1 && <span>{t('gameOf', { n: spot, total: games })}</span>}
              {!closed && <span>{t('roundOf', { n: round, total: rounds })}</span>}
            </p>
          </div>
        )}
        {final && <Podium table={table} />}
        {(!final || table.length > 3) && (
          <div>
            <p className="table-title">{closed ? 'XP' : t('points')}</p>
            <Ranking table={final ? table.slice(3) : table} score={score} most={most} />
          </div>
        )}
        <div className="actions">
          {waiting ? (
            <p className="waiting" role="status">
              {t(room.reconnecting ? 'reconnecting' : 'waitingHost')}
            </p>
          ) : (
            <button ref={primary} className="push" onClick={() => (final ? game.rematch() : game.nextRound())}>
              {t(final ? 'playAgain' : closed ? 'nextGame' : 'nextRound')}
            </button>
          )}
          {room?.host ? (
            <button className="plain" onClick={() => game.backToLobby()}>
              {t('toRoom')}
            </button>
          ) : (
            <button className="plain" onClick={() => game.toMenu()}>
              {t(room ? 'leaveRoom' : 'toMenu')}
            </button>
          )}
        </div>
      </section>
    </div>
  );
}

export function PauseScreen({ game }: { game: Game }) {
  const t = useT();
  const touch = useHud((s) => s.touch);
  const room = useHud((s) => s.room);
  const minigame = useHud((s) => s.minigame);
  const primary = useRef<HTMLButtonElement>(null);
  useEffect(() => primary.current?.focus(), []);
  return (
    <div className="veil">
      <section className="plate result" aria-labelledby="pause-title">
        <h2 id="pause-title">{room ? (game.call ? t('room') : `${t('room')} ${room.code}`) : t('paused')}</h2>
        {room && <p className="small">{t('stillRunning')}</p>}
        <p>{t(INFO[minigame].rule)}</p>
        <Controls minigame={minigame} touch={touch} />
        <div className="actions">
          <button ref={primary} className="push" onClick={() => game.togglePause()}>
            {t('resume')}
          </button>
          <button className="plain" onClick={() => game.toMenu()}>
            {t(room ? (room.host && !game.call ? 'closeRoom' : 'leaveRoom') : 'toMenu')}
          </button>
        </div>
      </section>
    </div>
  );
}
