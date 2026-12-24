import { useEffect, useRef } from 'react';
import type { Game } from '../game/game';
import { INFO } from '../game/minigames';
import { useHud, type HudPlayer, type HudState } from '../store';
import { Poster } from './Poster';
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
  /** Troca no meio da ação: aparece no lugar, sem passar pelo meio da tela. */
  quick?: boolean;
}

const QUIET: Order = { word: '', detail: '', tone: 'calm' };

function imaOrder(s: HudState, you: HudPlayer | undefined): Order {
  const holder = s.players.find((p) => p.id === s.holderId);
  const winner = s.players.find((p) => p.id === s.winnerId);
  if (winner) return { word: winner.you ? 'Sobreviveu' : '', detail: winner.you ? 'Desta vez.' : `${winner.name} sobreviveu`, tone: 'calm' };
  if (s.phase === 'intro') return { word: '', detail: 'Quem estiver com o peso quando o ímã ligar, morre.', tone: 'calm' };
  if (s.phase === 'pick') return { word: you?.alive ? 'Quem?' : '', detail: 'Sorteando quem fica com o peso', tone: 'calm' };
  if (s.phase === 'strike') {
    if (holder?.you) return { word: 'Tarde demais', detail: '', tone: 'danger' };
    return { word: '', detail: holder ? `${holder.name} já era` : '', tone: 'calm' };
  }
  if (s.phase === 'chase' && holder) {
    if (holder.you) return { word: 'Passe', detail: 'Encoste em alguém para se livrar do peso', tone: 'danger' };
    const who = `${holder.name} está com o peso`;
    if (you?.alive) return { word: 'Fuja', detail: who, tone: 'run' };
    return { word: '', detail: you ? who : `${who}. Você entra na próxima partida`, tone: 'calm' };
  }
  return QUIET;
}

function linhaOrder(s: HudState, you: HudPlayer | undefined): Order {
  const shooter = s.players.find((p) => p.id === s.holderId);
  const winner = s.players.find((p) => p.id === s.winnerId);
  const arrived = s.players.find((p) => p.id === s.arrivedId);
  if (winner) return { word: winner.you ? 'Venceu' : '', detail: `${winner.name} venceu com ${winner.score ?? 0} pontos`, tone: 'calm' };
  if (!shooter) return QUIET;
  if (s.phase === 'end') {
    if (arrived) {
      const word = arrived.you ? 'Chegou' : shooter.you ? 'Já era' : '';
      return { word, detail: arrived.you ? '' : `${arrived.name} chegou à torre`, tone: shooter.you ? 'danger' : 'calm' };
    }
    return { word: shooter.you ? 'Boa mira' : '', detail: 'Ninguém chegou à torre', tone: 'calm' };
  }
  if (shooter.you) {
    if (s.phase === 'ready') return { word: 'Atire', detail: 'Não deixe ninguém chegar à torre', tone: 'danger' };
    const detail = s.news ?? '';
    return s.armed ? { word: 'Atire', detail, tone: 'danger', quick: true } : { word: 'Carregando', detail, tone: 'calm', quick: true };
  }
  const who = `${shooter.name} está com o fuzil`;
  if (!you) return { word: '', detail: `${s.news ?? who}. Você entra na próxima partida`, tone: 'calm' };
  if (s.phase === 'ready') return { word: 'Corra', detail: `Chegue à torre. ${who}`, tone: 'run' };
  if (!you.alive) return { word: '', detail: s.news ?? (s.turn < s.turns ? 'Você volta na próxima vez' : who), tone: 'calm' };
  if (s.aimedAt) return { word: 'Abaixe', detail: 'O laser está em você. Pare atrás de algo', tone: 'danger', quick: true };
  return { word: 'Corra', detail: s.news ?? (s.armed ? 'Laser aceso: ele pode atirar' : 'Ele está recarregando'), tone: 'run', quick: true };
}

function orderOf(s: HudState): Order {
  if (s.room?.reconnecting) return { ...QUIET, detail: 'Reconectando…' };
  if (s.unstable) return { ...QUIET, detail: 'Conexão instável' };
  const you = s.players.find((p) => p.you);
  return s.minigame === 'linha' ? linhaOrder(s, you) : imaOrder(s, you);
}

/** O que o botão faz agora, ou null quando não faz nada. */
function verbOf(s: HudState): string | null {
  const you = s.players.find((p) => p.you);
  if (!you?.alive) return null;
  if (s.minigame === 'eletroima') return s.phase !== 'chase' ? null : s.holderId === you.id ? 'Agarrar' : 'Empurrar';
  if (s.phase !== 'run' && s.phase !== 'ready') return null;
  return s.scoped ? 'Atirar' : 'Mergulhar';
}

export function Hud({ game }: { game: Game }) {
  const players = useHud((s) => s.players);
  const round = useHud((s) => s.round);
  const totalRounds = useHud((s) => s.totalRounds);
  const holderId = useHud((s) => s.holderId);
  const touch = useHud((s) => s.touch);
  const muted = useHud((s) => s.muted);
  const screen = useHud((s) => s.screen);
  const inRoom = useHud((s) => s.room !== null);
  const poster = useHud((s) => s.poster);
  const scoped = useHud((s) => s.scoped);
  const armed = useHud((s) => s.armed);
  const clock = useHud((s) => s.clock);
  const turn = useHud((s) => s.turn);
  const turns = useHud((s) => s.turns);
  const minigame = useHud((s) => s.minigame);
  // Texto junto em uma linha: a tela só redesenha quando ele muda.
  const [word, detail, tone, quick] = useHud((s) => {
    const o = orderOf(s);
    return [o.word, o.detail, o.tone, o.quick ? 'quick' : ''].join('|');
  }).split('|');
  const verb = useHud(verbOf);
  const playing = screen === 'play' && poster === null;

  return (
    <div className="hud">
      {playing && scoped && <div className={`scope${armed ? ' armed' : ''}`} aria-hidden="true" />}
      {playing && !scoped && <Tags game={game} players={players} holderId={holderId} />}
      <ul className="roster" hidden={!playing}>
        <li className="roster-title">{minigame === 'linha' ? 'Pontos' : 'XP'}</li>
        {players.map((p) => (
          <li
            key={p.id}
            className={`entry${p.alive ? '' : ' out'}${p.id === holderId ? ' holder' : ''}${p.you ? ' you' : ''}`}
            style={{ '--c': p.color } as React.CSSProperties}
          >
            <span className="entry-points">{p.score ?? p.xp}</span>
            <span className="entry-name">{p.name}</span>
          </li>
        ))}
      </ul>
      {playing && (
        <div className={`order ${tone} ${quick}`} role="status">
          {word && (
            <strong key={word} className="order-word">
              {word}
            </strong>
          )}
          {clock > 0 && <span className={`clock${clock <= 10 ? ' late' : ''}`}>{clock}</span>}
          {detail && <span className="order-detail">{detail}</span>}
        </div>
      )}
      {screen === 'play' && poster !== null && <Poster key={round} game={game} seconds={poster} />}
      <div className="corner">
        <span className="round">
          Rodada {round} de {totalRounds}
          {turns > 1 && <small>{`${INFO[minigame].name}, vez ${turn} de ${turns}`}</small>}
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
      {!touch && playing && verb && (
        <p className="prompt">
          <kbd>{scoped ? 'Clique' : 'Espaço'}</kbd> {verb}
        </p>
      )}
      {touch && playing && verb && <TouchControls key={String(scoped)} game={game} label={verb} aim={scoped} />}
    </div>
  );
}
