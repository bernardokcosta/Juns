import { useEffect, useRef, useState, type PointerEvent } from 'react';
import type { Game } from '../game/game';
import { pushStick, STICK_REACH } from '../game/input';
import { fit } from './fit';

export type TouchMode = 'move' | 'aim' | 'tap';

interface Finger {
  id: number;
  x: number;
  y: number;
  time: number;
}

/** Um dedo por vez, do toque até soltar, mesmo que ele saia de cima do elemento. */
function useFinger(down: (f: Finger) => void, move: (now: Finger, before: Finger) => void, up: () => void) {
  const last = useRef<Finger | null>(null);
  const read = (e: PointerEvent): Finger => ({ id: e.pointerId, x: e.clientX, y: e.clientY, time: e.timeStamp });
  const end = (e: PointerEvent) => {
    if (last.current?.id !== e.pointerId) return;
    last.current = null;
    up();
  };
  return {
    onPointerDown: (e: PointerEvent) => {
      if (last.current) return;
      last.current = read(e);
      e.currentTarget.setPointerCapture(e.pointerId);
      down(last.current);
    },
    onPointerMove: (e: PointerEvent) => {
      const before = last.current;
      if (before?.id !== e.pointerId) return;
      last.current = read(e);
      move(last.current, before);
    },
    onPointerUp: end,
    onPointerCancel: end,
    onLostPointerCapture: end,
  };
}

const nothing = () => {};

/** Direcional: nasce onde o dedo encosta e vai atrás dele quando ele se afasta. */
function Stick({ game }: { game: Game }) {
  const ring = useRef<HTMLDivElement>(null);
  const knob = useRef<HTMLElement>(null);
  const base = useRef({ x: 0, y: 0 });
  const [held, setHeld] = useState(false);
  // Direto no elemento: redesenhar o React a cada movimento do dedo pesa em celular fraco.
  const place = (x: number, y: number) => {
    ring.current!.style.translate = `${base.current.x}px ${base.current.y}px`;
    knob.current!.style.translate = `${x}px ${y}px`;
  };
  const rest = () => {
    game.input.stick.x = game.input.stick.z = 0;
  };
  // Morreu ou a rodada acabou com o dedo na tela: ninguém avisa que ele soltou.
  useEffect(() => rest, [game]);

  const finger = useFinger(
    (f) => {
      base.current = { x: f.x, y: f.y };
      place(0, 0);
      setHeld(true);
    },
    (f) => {
      const push = pushStick(base.current, f);
      base.current = push.base;
      game.input.stick.x = push.x;
      game.input.stick.z = push.z;
      place(f.x - push.base.x, f.y - push.base.y);
    },
    () => {
      ring.current!.style.translate = knob.current!.style.translate = '';
      setHeld(false);
      rest();
    },
  );
  return (
    <div className="stick-zone" {...finger}>
      <div className={`stick${held ? ' held' : ''}`} ref={ring} style={{ '--reach': `${STICK_REACH}px` } as React.CSSProperties}>
        <i ref={knob} />
      </div>
    </div>
  );
}

/** Com o fuzil: arrastar em qualquer lugar da tela move a mira. */
function AimZone({ game }: { game: Game }) {
  return <div className="aim-zone" {...useFinger(nothing, (now, was) => game.input.drag(now.x - was.x, now.y - was.y, now.time - was.time), nothing)} />;
}

function ActionPad({ game, label, live, aims = false, press, small = false }: { game: Game; label: string; live: boolean; aims?: boolean; press: () => void; small?: boolean }) {
  const [held, setHeld] = useState(false);
  const finger = useFinger(
    () => {
      setHeld(true);
      if (live) press();
    },
    // O dedo que atira também mira, sem precisar sair do botão.
    (now, was) => aims && game.input.drag(now.x - was.x, now.y - was.y, now.time - was.time),
    () => setHeld(false),
  );
  return (
    <button className={`pad${small ? ' small' : ''}${held ? ' held' : ''}${live ? '' : ' idle'}`} style={fit(label)} type="button" tabIndex={-1} {...finger}>
      <span>{label}</span>
    </button>
  );
}

/** `live` é falso enquanto o botão não faz nada: ele fica apagado no lugar, para o dedo já saber onde é. */
export function TouchControls({ game, label, push, live, mode }: { game: Game; label: string; push: string | null; live: boolean; mode: TouchMode }) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Impede o gesto de voltar na borda da tela, a lupa e a seleção de texto do iPhone. O React não deixa cancelar daqui.
    const block = (e: TouchEvent) => e.cancelable && e.preventDefault();
    const el = root.current!;
    el.addEventListener('touchstart', block, { passive: false });
    return () => el.removeEventListener('touchstart', block);
  }, []);
  return (
    <div className="touch" ref={root}>
      {mode === 'move' && <Stick game={game} />}
      {mode === 'aim' && <AimZone game={game} />}
      {/* Só um botão importa: a tela inteira serve. */}
      {mode === 'tap' && <div className="aim-zone" onPointerDown={() => live && game.input.press()} />}
      <ActionPad game={game} label={label} live={live} aims={mode === 'aim'} press={() => game.input.press()} />
      {push && <ActionPad game={game} label={push} live={live} press={() => game.input.shove()} small />}
    </div>
  );
}
