import { useEffect, useRef } from 'react';
import type { Game } from '../game/game';
import { useHud, type HudPlayer } from '../store';
import { Gauge } from './Gauge';
import { TouchControls } from './TouchControls';

const HINTS = { pickup: 'Pegar', throw: 'Arremessar', shove: 'Empurrar' } as const;

function Metal({ count }: { count: number }) {
  return (
    <span className="metal" aria-label={`${count} de metal`}>
      {Array.from({ length: count }, (_, i) => (
        <i key={i} />
      ))}
    </span>
  );
}

interface Placed {
  el: HTMLElement;
  x: number;
  /** Base da etiqueta. */
  y: number;
  w: number;
  h: number;
}

/** Afasta etiquetas umas das outras e tira de baixo do mostrador. A sua não sai do lugar. */
function arrange(tags: Placed[], dial: DOMRect | undefined): void {
  const underDial = (t: Placed) =>
    dial !== undefined && t.x + t.w / 2 > dial.left && t.x - t.w / 2 < dial.right && t.y - t.h < dial.bottom + 3;
  const done: Placed[] = [];
  for (const t of tags) {
    if (underDial(t)) t.y = dial!.bottom + 3 + t.h;
    for (let pass = 0; pass < tags.length; pass++) {
      const hit = done.find(
        (o) => Math.abs(o.x - t.x) < (o.w + t.w) / 2 + 2 && t.y > o.y - o.h - 2 && t.y - t.h < o.y + 2,
      );
      if (!hit) break;
      t.y = hit.y - hit.h - 3;
      if (underDial(t) || t.y - t.h < 0) t.y = hit.y + 3 + t.h;
    }
    done.push(t);
  }
}

function Tags({ game, players }: { game: Game; players: HudPlayer[] }) {
  const refs = useRef<(HTMLDivElement | null)[]>([]);
  useEffect(() => {
    const at = { x: 0, y: 0, visible: false };
    const update = (g: Game) => {
      const shown: Placed[] = [];
      refs.current.forEach((el, i) => {
        if (!el) return;
        g.view.labelAt(i, at);
        el.style.opacity = at.visible ? '1' : '0';
        if (at.visible) {
          const tag = { el, x: at.x, y: at.y, w: el.offsetWidth, h: el.offsetHeight };
          if (g.session.roster[i]?.you) shown.unshift(tag);
          else shown.push(tag);
        }
        const grip = el.querySelector<HTMLElement>('.grip');
        const p = g.session.state.players[i];
        if (grip && p) {
          grip.style.opacity = p.post >= 0 || p.grip < 0.97 ? '1' : '0';
          grip.style.setProperty('--grip', p.grip.toFixed(3));
        }
      });
      arrange(shown, document.querySelector('.dial')?.getBoundingClientRect());
      for (const t of shown) {
        t.el.style.transform = `translate(${t.x.toFixed(1)}px, ${t.y.toFixed(1)}px) translate(-50%, -100%)`;
      }
    };
    game.onFrame.add(update);
    return () => void game.onFrame.delete(update);
  }, [game]);

  return (
    <div className="tags" aria-hidden="true">
      {players.map((p, i) => (
        <div
          key={p.id}
          className={p.you ? 'tag you' : 'tag'}
          ref={(el) => {
            refs.current[i] = el;
          }}
        >
          <Metal count={p.metal} />
          <span className="tag-name" style={{ '--c': p.color } as React.CSSProperties}>
            {p.name}
          </span>
          {p.you && <span className="grip" />}
        </div>
      ))}
    </div>
  );
}

function useMessage(): { text: string; tone: string } {
  const phase = useHud((s) => s.phase);
  const locked = useHud((s) => s.locked);
  const targetId = useHud((s) => s.targetId);
  const winnerId = useHud((s) => s.winnerId);
  const players = useHud((s) => s.players);
  const reconnecting = useHud((s) => s.room?.reconnecting ?? false);
  const unstable = useHud((s) => s.unstable);
  const you = players.find((p) => p.you);
  const target = players.find((p) => p.id === targetId);
  const winner = players.find((p) => p.id === winnerId);
  if (reconnecting) return { text: 'Reconectando…', tone: 'warn' };
  if (unstable) return { text: 'Conexão instável', tone: 'warn' };
  if (winner) return { text: winner.you ? 'Você sobreviveu!' : `${winner.name} sobreviveu!`, tone: 'win' };
  if (phase === 'intro') return { text: 'Preparar…', tone: 'calm' };
  if (phase === 'aim' && target) {
    if (target.you) return { text: locked ? 'Segure firme!' : 'O ímã está mirando em você!', tone: 'danger' };
    return { text: locked ? 'Vai ligar!' : `Mirando em ${target.name}`, tone: 'warn' };
  }
  if (phase === 'pull') return { text: you?.alive ? 'Segure firme!' : 'Ímã ligado!', tone: 'pull' };
  if (!you) return { text: 'Você entra na próxima partida', tone: 'calm' };
  if (!you.alive) return { text: 'Você virou sucata', tone: 'calm' };
  if (phase === 'dump') return { text: 'Ímã desligado', tone: 'calm' };
  return { text: 'Jogue sucata nos outros', tone: 'calm' };
}

export function Hud({ game }: { game: Game }) {
  const players = useHud((s) => s.players);
  const round = useHud((s) => s.round);
  const totalRounds = useHud((s) => s.totalRounds);
  const targetId = useHud((s) => s.targetId);
  const hint = useHud((s) => s.hint);
  const nearPost = useHud((s) => s.nearPost);
  const holding = useHud((s) => s.holding);
  const phase = useHud((s) => s.phase);
  const touch = useHud((s) => s.touch);
  const muted = useHud((s) => s.muted);
  const screen = useHud((s) => s.screen);
  const inRoom = useHud((s) => s.room !== null);
  const message = useMessage();
  const danger = (phase === 'aim' || phase === 'pull') && nearPost && !holding;

  return (
    <div className="hud">
      {screen === 'play' && <Tags game={game} players={players} />}
      <ul className="roster" hidden={screen !== 'play'}>
        {players.map((p) => (
          <li
            key={p.id}
            className={`entry${p.alive ? '' : ' out'}${p.id === targetId ? ' target' : ''}${p.you ? ' you' : ''}`}
            style={{ '--c': p.color } as React.CSSProperties}
          >
            <span className="entry-points">{p.points}</span>
            <span className="entry-name">{p.name}</span>
            <Metal count={p.alive ? p.metal : 0} />
          </li>
        ))}
      </ul>
      <div className="dial">
        <Gauge game={game} />
        <p className={`status ${message.tone}`} role="status">
          {message.text}
        </p>
      </div>
      <div className="corner">
        <span className="round">
          Rodada {round} de {totalRounds}
        </span>
        <button
          className="icon"
          onClick={() => game.toggleMute()}
          aria-label={muted ? 'Ligar som' : 'Desligar som'}
          title={muted ? 'Ligar som' : 'Desligar som'}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 9v6h4l5 4V5L8 9z" fill="currentColor" />
            {muted ? (
              <path d="M16 9l5 6m0-6l-5 6" />
            ) : (
              <path d="M16 9q2 3 0 6M18.5 6.5q4 5.5 0 11" />
            )}
          </svg>
        </button>
        <button className="icon" onClick={() => game.togglePause()} aria-label={inRoom ? 'Abrir menu' : 'Pausar'} title={inRoom ? 'Abrir menu' : 'Pausar'}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            {inRoom ? <path d="M4 7h16M4 12h16M4 17h16" /> : <path d="M8 6v12M16 6v12" strokeWidth="4" />}
          </svg>
        </button>
      </div>
      {!touch && screen === 'play' && (hint || danger) && (
        <p className="prompt">
          {danger ? (
            <>
              <kbd>Shift</kbd> Segurar no poste
            </>
          ) : (
            hint && (
              <>
                <kbd>Espaço</kbd> {HINTS[hint]}
              </>
            )
          )}
        </p>
      )}
      {touch && screen === 'play' && (
        <TouchControls game={game} label={hint ? HINTS[hint] : 'Ação'} holdLit={danger || holding} />
      )}
    </div>
  );
}
