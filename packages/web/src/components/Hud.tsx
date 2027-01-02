import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { TRIAGEM } from '@juns/engine';
import type { Game } from '../game/game';
import { INFO } from '../game/minigames';
import { t, useT } from '../i18n';
import { useHud, type HudPlayer, type HudState } from '../store';
import { fit } from './fit';
import { Poster } from './Poster';
import { CornerButtons } from './Settings';
import { TouchControls } from './TouchControls';

interface Placed {
  el: HTMLElement;
  x: number;
  /** Base da etiqueta. */
  y: number;
  w: number;
  h: number;
}

const overlaps = (t: Placed, r: DOMRect) =>
  r.width > 0 && t.x + t.w / 2 > r.left && t.x - t.w / 2 < r.right && t.y - t.h < r.bottom + 3;

/**
 * Afasta etiquetas umas das outras e tira de baixo dos textos do alto da tela. O placar e o canto são
 * altos no celular deitado: ali a etiqueta sai para o meio da tela se for mais perto do que descer.
 */
function arrange(tags: Placed[], order: DOMRect | undefined, sides: DOMRect[], width: number): void {
  const covered = (t: Placed) => order !== undefined && overlaps(t, order);
  const done: Placed[] = [];
  for (const t of tags) {
    for (const r of sides) {
      if (!overlaps(t, r)) continue;
      const down = r.bottom + 3 + t.h - t.y;
      const aside = r.left + r.right < width ? r.right + 4 + t.w / 2 - t.x : r.left - 4 - t.w / 2 - t.x;
      if (Math.abs(aside) < down) t.x += aside;
      else t.y += down;
    }
    if (covered(t)) t.y = order!.bottom + 3 + t.h;
    // Sobe até bater em algum texto. Daí em diante só desce, senão ficaria indo e voltando entre dois nomes.
    let falling = false;
    for (let pass = 0; pass < tags.length * 2; pass++) {
      const hit = done.find(
        (o) => Math.abs(o.x - t.x) < (o.w + t.w) / 2 + 2 && t.y > o.y - o.h - 2 && t.y - t.h < o.y + 2,
      );
      if (!hit) break;
      if (!falling) t.y = hit.y - hit.h - 3;
      falling ||= covered(t) || sides.some((r) => overlaps(t, r)) || t.y - t.h < 0;
      if (falling) t.y = hit.y + 3 + t.h;
    }
    done.push(t);
  }
}

/** De quanto em quanto tempo os tamanhos são conferidos mesmo sem nada ter mudado, em milissegundos. */
const MEASURE_EVERY = 400;

function Tags({ game, players, holderId }: { game: Game; players: HudPlayer[]; holderId: string | null }) {
  const refs = useRef<(HTMLDivElement | null)[]>([]);
  // Perguntar tamanhos ao navegador a cada quadro o faz refazer a página: só depois de ela mudar.
  const measured = useRef(0);
  useLayoutEffect(() => {
    measured.current = 0;
  });
  useEffect(() => {
    const at = { x: 0, y: 0, visible: false };
    const placed: Placed[] = [];
    let width = 0;
    let order: DOMRect | undefined;
    let sides: DOMRect[] = [];
    const measure = (g: Game) => {
      const box = (selector: string) => document.querySelector(selector)?.getBoundingClientRect();
      width = g.view.canvas.clientWidth;
      order = box('.order');
      sides = [box('.hud .roster'), box('.hud .corner'), box('.hud .round')].filter((r) => r !== undefined);
      refs.current.forEach((el, i) => {
        if (el) placed[i] = { el, x: 0, y: 0, w: el.offsetWidth, h: el.offsetHeight };
        else delete placed[i];
      });
    };
    const update = (g: Game) => {
      const now = performance.now();
      if (now - measured.current > MEASURE_EVERY) {
        measured.current = now;
        measure(g);
      }
      const shown: Placed[] = [];
      placed.forEach((tag, i) => {
        g.view.labelAt(i, at);
        // Na Triagem ninguém sai do lugar: nome de quem está fora do quadro só ocupa a tela.
        if (g.session.minigame === 'triagem' && (at.x < 0 || at.x > width)) at.visible = false;
        tag.el.style.opacity = at.visible ? '1' : '0';
        if (!at.visible) return;
        // Na tela em pé a arena não cabe inteira: quem saiu do quadro fica marcado na borda.
        tag.x = Math.max(tag.w / 2 + 6, Math.min(width - tag.w / 2 - 6, at.x));
        tag.y = at.y;
        if (g.session.roster[i]?.you) shown.unshift(tag);
        else shown.push(tag);
      });
      arrange(shown, order, sides, width);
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
          className={`tag${p.you ? ' you' : ''}${p.id === holderId ? ' holder' : ''}${p.hurt ? ' hurt' : ''}`}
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
  if (winner) return { word: winner.you ? t('oSurvived') : '', detail: winner.you ? t('thisTime') : t('survived', winner), tone: 'calm' };
  if (s.phase === 'intro') return { word: '', detail: t('imaRule'), tone: 'calm' };
  if (s.phase === 'pick') return { word: you?.alive ? t('oWho') : '', detail: t('picking'), tone: 'calm' };
  if (s.phase === 'strike') {
    if (holder?.you) return { word: t('oTooLate'), detail: '', tone: 'danger' };
    return { word: '', detail: holder ? t('isGone', holder) : '', tone: 'calm' };
  }
  if (s.phase === 'chase' && holder) {
    if (holder.you) return { word: t('oPass'), detail: t('passHint'), tone: 'danger' };
    const who = t('hasWeight', holder);
    if (you?.alive) return { word: t('oFlee'), detail: who, tone: 'run' };
    return { word: '', detail: you ? who : t('joinNext'), tone: 'calm' };
  }
  return QUIET;
}

function linhaOrder(s: HudState, you: HudPlayer | undefined): Order {
  const shooter = s.players.find((p) => p.id === s.holderId);
  const winner = s.players.find((p) => p.id === s.winnerId);
  const arrived = s.players.find((p) => p.id === s.arrivedId);
  if (winner) return { word: winner.you ? t('oWon') : '', detail: winner.you ? '' : t('wonRound', winner), tone: 'calm' };
  if (!shooter) return QUIET;
  if (s.phase === 'end') {
    if (arrived) {
      const word = arrived.you ? t('oArrived') : shooter.you ? t('oGone') : '';
      return { word, detail: arrived.you ? '' : t('arrived', arrived), tone: shooter.you ? 'danger' : 'calm' };
    }
    return { word: shooter.you ? t('oGoodAim') : '', detail: t('nobody'), tone: 'calm' };
  }
  if (shooter.you) {
    if (s.phase === 'ready') return { word: t('oShoot'), detail: t('shootHint'), tone: 'danger' };
    const detail = s.news ?? '';
    return s.armed ? { word: t('oShoot'), detail, tone: 'danger', quick: true } : { word: t('oReload'), detail, tone: 'calm', quick: true };
  }
  if (!you) return { word: '', detail: s.news ?? t('joinNext'), tone: 'calm' };
  if (s.phase === 'ready') return { word: t('oRun'), detail: t('reachTower'), tone: 'run' };
  if (!you.alive) return { word: '', detail: s.news ?? (s.turn < s.turns ? t('nextTurn') : t('hasRifle', shooter)), tone: 'calm' };
  if (s.aimedAt) return { word: t('oDuck'), detail: t('duckHint'), tone: 'danger', quick: true };
  if (you.hurt) return { word: t('oRun'), detail: t('hurtHint'), tone: 'danger', quick: true };
  return { word: t('oRun'), detail: s.news ?? (s.armed ? t('laserOn') : t('reloading', shooter)), tone: 'run', quick: true };
}

function triOrder(s: HudState, you: HudPlayer | undefined): Order {
  const winner = s.players.find((p) => p.id === s.winnerId);
  if (winner) return { word: winner.you ? t('oSurvived') : '', detail: winner.you ? t('thisTime') : t('survived', winner), tone: 'calm' };
  if (!you) return { word: '', detail: s.news ?? t('joinNext'), tone: 'calm' };
  if (!you.alive) return { word: t('oGone'), detail: s.news ?? '', tone: 'calm' };
  if (s.phase === 'ready') return { word: t('oBurn'), detail: t('onlyArt'), tone: 'run' };
  const detail = s.errors >= TRIAGEM.MAX_ERRORS - 1 ? t('lastChance') : (s.news ?? '');
  switch (s.cue) {
    case 'tool':
    case 'art':
      return { word: t('oWrong'), detail: t(s.cue === 'tool' ? 'wasTool' : 'wasArt'), tone: 'danger', quick: true };
    // As duas primeiras peças ensinam a regra.
    case 'burn':
      return { word: t('oBurn'), detail: t('onlyArt'), tone: 'run', quick: true };
    case 'let':
      return { word: t('oLet'), detail: t('onlyArt'), tone: 'calm', quick: true };
    case 'faster':
      return { word: t('oFaster'), detail, tone: 'danger', quick: true };
    default:
      return { word: '', detail, tone: 'calm' };
  }
}

/** O relógio da Linha de Tiro, com uma barra que esvazia. */
function Clock() {
  const clock = useHud((s) => s.clock);
  const left = useHud((s) => s.timeLeft);
  if (clock <= 0) return null;
  return (
    <span className={`clock${clock <= 10 ? ' late' : ''}`}>
      {clock}
      <i className="gauge" aria-hidden="true">
        <b style={{ transform: `scaleX(${left.toFixed(3)})` }} />
      </i>
    </span>
  );
}

/** Quanto falta para o fuzil atirar de novo. */
function Reload() {
  const loaded = useHud((s) => s.loaded);
  return (
    <i className="gauge reload" aria-hidden="true">
      <b style={{ transform: `scaleX(${loaded.toFixed(3)})` }} />
    </i>
  );
}

/** Triagem: uma marca para cada erro que ainda cabe. */
function Strikes() {
  const errors = useHud((s) => s.errors);
  return (
    <span className="strikes" aria-hidden="true">
      {Array.from({ length: TRIAGEM.MAX_ERRORS }, (_, i) => (
        <svg key={i} viewBox="0 0 24 24" className={i < errors ? 'on' : ''}>
          <path d="M5 5l14 14M19 5L5 19" />
        </svg>
      ))}
    </span>
  );
}

/** Tempo do cartaz subindo, igual ao do CSS. */
const LIFT = 420;

/** O cartaz ainda fica na tela enquanto sobe. */
function useCurtain(poster: number | null): number | null {
  const [last, setLast] = useState(poster);
  useEffect(() => {
    if (poster !== null) return setLast(poster);
    const timer = setTimeout(() => setLast(null), LIFT);
    return () => clearTimeout(timer);
  }, [poster]);
  return poster ?? last;
}

const ORDERS = { eletroima: imaOrder, linha: linhaOrder, triagem: triOrder } as const;

/** O mouse está solto no meio da mira. O clique passa por aqui e chega ao jogo, que o prende de novo. */
function ClickToAim() {
  return (
    <div className="click-to-aim" role="alert">
      <div className="plate">
        <svg viewBox="0 0 24 34" aria-hidden="true">
          <path d="M12 1.5a9.5 9.5 0 0 0-9.5 9.5v12a9.5 9.5 0 0 0 19 0V11A9.5 9.5 0 0 0 12 1.5Z" />
          <path className="button" d="M12 1.5A9.5 9.5 0 0 0 2.5 11v3H12Z" />
        </svg>
        <strong>{t('oClick')}</strong>
        <p>{t('looseMouse')}</p>
      </div>
    </div>
  );
}

function orderOf(s: HudState): Order {
  if (s.room?.reconnecting) return { ...QUIET, detail: t('reconnecting') };
  if (s.unstable) return { ...QUIET, detail: t('unstable') };
  const you = s.players.find((p) => p.you);
  return ORDERS[s.minigame](s, you);
}

/** O que o botão de ação faz, ou null para quem não joga agora. */
function verbOf(s: HudState): string | null {
  const you = s.players.find((p) => p.you);
  if (!you?.alive || s.phase === 'over' || s.phase === 'end') return null;
  if (s.minigame === 'eletroima') return t(s.holderId === you.id ? 'grab' : 'shove');
  if (s.minigame === 'triagem') return t('burn');
  return t(s.scoped ? 'shoot' : 'dive');
}
/** O segundo botão, só de quem corre na Linha de Tiro. */
const pushOf = (s: HudState): string | null => (s.minigame === 'linha' && !s.scoped && verbOf(s) ? t('shove') : null);
/** Falso enquanto apertar não adianta. */
const verbCounts = (s: HudState): boolean => (s.minigame === 'eletroima' ? s.phase === 'chase' : s.phase === 'run' || s.phase === 'ready');

export function Hud({ game }: { game: Game }) {
  useT();
  const players = useHud((s) => s.players);
  const round = useHud((s) => s.round);
  const rounds = useHud((s) => s.rounds);
  const holderId = useHud((s) => s.holderId);
  const touch = useHud((s) => s.touch);
  const screen = useHud((s) => s.screen);
  const inRoom = useHud((s) => s.room !== null);
  const poster = useHud((s) => s.poster);
  const scoped = useHud((s) => s.scoped);
  const armed = useHud((s) => s.armed);
  const loose = useHud((s) => s.loose && !s.paused);
  const pad = useHud((s) => s.pad);
  const curtain = useCurtain(poster);
  const running = useHud((s) => s.phase === 'run');
  const alive = useHud((s) => s.players.some((p) => p.you && p.alive));
  const turn = useHud((s) => s.turn);
  const turns = useHud((s) => s.turns);
  const minigame = useHud((s) => s.minigame);
  // Texto junto em uma linha: a tela só redesenha quando ele muda.
  const [word, detail, tone, quick] = useHud((s) => {
    const o = orderOf(s);
    return [o.word, o.detail, o.tone, o.quick ? 'quick' : ''].join('\n');
  }).split('\n') as [string, string, string, string];
  const verb = useHud(verbOf);
  const push = useHud(pushOf);
  const live = useHud(verbCounts);
  const mode = scoped ? 'aim' : minigame === 'triagem' ? 'tap' : 'move';
  const playing = screen === 'play' && poster === null;
  const menuLabel = t(inRoom ? 'openMenu' : 'pause');

  return (
    <div className={`hud${screen === 'play' ? '' : ' resting'}`}>
      {playing && scoped && <div className={`scope${armed ? ' armed' : ''}`} aria-hidden="true" />}
      {playing && scoped && loose && <ClickToAim />}
      {playing && !scoped && <Tags game={game} players={players} holderId={holderId} />}
      <ul className="roster" hidden={!playing}>
        <li className="roster-title">{minigame === 'linha' || rounds > 1 ? t('points') : 'XP'}</li>
        {players.map((p) => (
          <li
            key={p.id}
            className={`entry${p.alive ? '' : ' out'}${p.id === holderId ? ' holder' : ''}${p.you ? ' you' : ''}${p.hurt ? ' hurt' : ''}`}
            style={{ '--c': p.color } as React.CSSProperties}
          >
            <span className="entry-points">{p.score ?? (rounds > 1 ? p.points : p.xp)}</span>
            <span className="entry-name">{p.name}</span>
          </li>
        ))}
      </ul>
      {playing && (
        <div className={`order ${tone} ${quick}`} role="status">
          {word && (
            <strong key={word} className="order-word" style={fit(word, true)}>
              {word}
            </strong>
          )}
          {scoped && running && !armed && <Reload />}
          {minigame === 'triagem' && alive && <Strikes />}
          {minigame === 'linha' && <Clock />}
          {detail && <span className="order-detail">{detail}</span>}
        </div>
      )}
      {screen === 'play' && curtain !== null && <Poster key={minigame} game={game} seconds={curtain} leaving={poster === null} />}
      {/* Antes dos botões do canto: a área de toque cobre a tela inteira e não pode tapar a pausa. */}
      {touch && playing && verb && <TouchControls key={mode} game={game} label={verb} push={push} live={live} mode={mode} />}
      <div className="corner">
        <span className="round">
          {t(INFO[minigame].name)}
          <small>{t('roundOf', { n: round, total: rounds })}</small>
          {turns > 1 && <small>{t('turnOf', { n: turn, total: turns })}</small>}
        </span>
        <CornerButtons game={game} />
        <button className="icon pause-button" onClick={() => game.togglePause()} aria-label={menuLabel} title={menuLabel}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            {inRoom ? <path d="M4 7h16M4 12h16M4 17h16" /> : <path d="M8 6v12M16 6v12" strokeWidth="4" />}
          </svg>
        </button>
      </div>
      {!touch && playing && verb && live && (
        <p className="prompt">
          <span>
            {pad ? <kbd className="round-key">A</kbd> : <kbd>{t(scoped ? 'click' : 'space')}</kbd>} {verb}
          </span>
          {push && (
            <span>
              {pad ? <kbd className="round-key">B</kbd> : <kbd>E</kbd>} {push}
            </span>
          )}
        </p>
      )}
    </div>
  );
}
