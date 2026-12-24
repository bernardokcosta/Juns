import { useEffect, useRef } from 'react';
import type { Game } from '../game/game';
import { useHud, type HudPlayer } from '../store';
import { TouchControls } from './TouchControls';

interface Placed {
  el: HTMLElement;
  x: number;
  /** Base da etiqueta. */
  y: number;
  w: number;
  h: number;
}

/** Afasta etiquetas umas das outras e tira de baixo da ordem. A primeira não sai do lugar. */
function arrange(tags: Placed[], order: DOMRect | undefined): void {
  const covered = (t: Placed) =>
    order !== undefined && t.x + t.w / 2 > order.left && t.x - t.w / 2 < order.right && t.y - t.h < order.bottom + 3;
  const done: Placed[] = [];
  for (const t of tags) {
    if (covered(t)) t.y = order!.bottom + 3 + t.h;
    for (let pass = 0; pass < tags.length; pass++) {
      const hit = done.find(
        (o) => Math.abs(o.x - t.x) < (o.w + t.w) / 2 + 2 && t.y > o.y - o.h - 2 && t.y - t.h < o.y + 2,
      );
      if (!hit) break;
      t.y = hit.y - hit.h - 3;
      if (covered(t) || t.y - t.h < 0) t.y = hit.y + 3 + t.h;
    }
    done.push(t);
  }
}

function Tags({ game, players, holderId }: { game: Game; players: HudPlayer[]; holderId: string | null }) {
  const refs = useRef<(HTMLDivElement | null)[]>([]);
  useEffect(() => {
    const at = { x: 0, y: 0, visible: false };
    const update = (g: Game) => {
      const shown: Placed[] = [];
      const width = g.view.canvas.clientWidth;
      refs.current.forEach((el, i) => {
        if (!el) return;
        g.view.labelAt(i, at);
        el.style.opacity = at.visible ? '1' : '0';
        if (!at.visible) return;
        const w = el.offsetWidth;
        // Na tela em pé a arena não cabe inteira: quem saiu do quadro fica marcado na borda.
        const x = Math.max(w / 2 + 6, Math.min(width - w / 2 - 6, at.x));
        const tag = { el, x, y: at.y, w, h: el.offsetHeight };
        if (g.session.roster[i]?.you) shown.unshift(tag);
        else shown.push(tag);
      });
      arrange(shown, document.querySelector('.order')?.getBoundingClientRect());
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
          className={`tag${p.you ? ' you' : ''}${p.id === holderId ? ' holder' : ''}`}
          style={{ '--c': p.color } as React.CSSProperties}
          ref={(el) => {
            refs.current[i] = el;
          }}
        >
          {p.name}
        </div>
      ))}
    </div>
  );
}

interface Order {
  /** A ordem, em letras enormes. */
  word: string;
  detail: string;
  tone: 'calm' | 'run' | 'danger';
}

function useOrder(): Order {
  const phase = useHud((s) => s.phase);
  const holderId = useHud((s) => s.holderId);
  const winnerId = useHud((s) => s.winnerId);
  const players = useHud((s) => s.players);
  const reconnecting = useHud((s) => s.room?.reconnecting ?? false);
  const unstable = useHud((s) => s.unstable);
  const you = players.find((p) => p.you);
  const holder = players.find((p) => p.id === holderId);
  const winner = players.find((p) => p.id === winnerId);
  if (reconnecting) return { word: '', detail: 'Reconectando…', tone: 'calm' };
  if (unstable) return { word: '', detail: 'Conexão instável', tone: 'calm' };
  if (winner) return { word: winner.you ? 'Sobreviveu' : '', detail: winner.you ? 'Desta vez.' : `${winner.name} sobreviveu`, tone: 'calm' };
  if (phase === 'intro') return { word: '', detail: 'Quem estiver com o peso quando o ímã ligar, morre.', tone: 'calm' };
  if (phase === 'pick') return { word: you?.alive ? 'Quem?' : '', detail: 'Sorteando quem fica com o peso', tone: 'calm' };
  if (phase === 'strike') {
    if (holder?.you) return { word: 'Tarde demais', detail: '', tone: 'danger' };
    return { word: '', detail: holder ? `${holder.name} já era` : '', tone: 'calm' };
  }
  if (phase === 'chase' && holder) {
    if (holder.you) return { word: 'Passe', detail: 'Encoste em alguém para se livrar do peso', tone: 'danger' };
    const who = `${holder.name} está com o peso`;
    if (you?.alive) return { word: 'Fuja', detail: who, tone: 'run' };
    return { word: '', detail: you ? who : `${who}. Você entra na próxima partida`, tone: 'calm' };
  }
  return { word: '', detail: '', tone: 'calm' };
}

export function Hud({ game }: { game: Game }) {
  const players = useHud((s) => s.players);
  const round = useHud((s) => s.round);
  const totalRounds = useHud((s) => s.totalRounds);
  const holderId = useHud((s) => s.holderId);
  const phase = useHud((s) => s.phase);
  const touch = useHud((s) => s.touch);
  const muted = useHud((s) => s.muted);
  const screen = useHud((s) => s.screen);
  const inRoom = useHud((s) => s.room !== null);
  const order = useOrder();
  const you = players.find((p) => p.you);
  const verb = you && holderId === you.id ? 'Agarrar' : 'Empurrar';

  return (
    <div className="hud">
      {screen === 'play' && <Tags game={game} players={players} holderId={holderId} />}
      <ul className="roster" hidden={screen !== 'play'}>
        {players.map((p) => (
          <li
            key={p.id}
            className={`entry${p.alive ? '' : ' out'}${p.id === holderId ? ' holder' : ''}${p.you ? ' you' : ''}`}
            style={{ '--c': p.color } as React.CSSProperties}
          >
            <span className="entry-points">{p.points}</span>
            <span className="entry-name">{p.name}</span>
          </li>
        ))}
      </ul>
      {screen === 'play' && (
        <div className={`order ${order.tone}`} role="status">
          {order.word && (
            <strong key={order.word} className="order-word">
              {order.word}
            </strong>
          )}
          {order.detail && <span className="order-detail">{order.detail}</span>}
        </div>
      )}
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
            {muted ? <path d="M16 9l5 6m0-6l-5 6" /> : <path d="M16 9q2 3 0 6M18.5 6.5q4 5.5 0 11" />}
          </svg>
        </button>
        <button className="icon" onClick={() => game.togglePause()} aria-label={inRoom ? 'Abrir menu' : 'Pausar'} title={inRoom ? 'Abrir menu' : 'Pausar'}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            {inRoom ? <path d="M4 7h16M4 12h16M4 17h16" /> : <path d="M8 6v12M16 6v12" strokeWidth="4" />}
          </svg>
        </button>
      </div>
      {!touch && screen === 'play' && phase === 'chase' && you?.alive && (
        <p className="prompt">
          <kbd>Espaço</kbd> {verb}
        </p>
      )}
      {touch && screen === 'play' && you?.alive && <TouchControls game={game} label={verb} />}
    </div>
  );
}
