import { useRef, useState, type PointerEvent } from 'react';
import type { Game } from '../game/game';

const REACH = 52;

/** Com o fuzil: arrastar em qualquer lugar da tela move a mira. */
function AimZone({ game }: { game: Game }) {
  const last = useRef<{ id: number; x: number; y: number } | null>(null);
  const end = (e: PointerEvent) => {
    if (last.current?.id === e.pointerId) last.current = null;
  };
  return (
    <div
      className="aim-zone"
      onPointerDown={(e) => {
        if (last.current) return;
        last.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const from = last.current;
        if (from?.id !== e.pointerId) return;
        game.input.drag(e.clientX - from.x, e.clientY - from.y);
        last.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
      }}
      onPointerUp={end}
      onPointerCancel={end}
    />
  );
}

export function TouchControls({ game, label, mode }: { game: Game; label: string; mode: 'move' | 'aim' | 'tap' }) {
  const pointer = useRef<number | null>(null);
  const [base, setBase] = useState<{ x: number; y: number } | null>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });

  const move = (e: PointerEvent, origin: { x: number; y: number }) => {
    let x = e.clientX - origin.x;
    let y = e.clientY - origin.y;
    const d = Math.hypot(x, y);
    if (d > REACH) {
      x *= REACH / d;
      y *= REACH / d;
    }
    setKnob({ x, y });
    const live = d > 9;
    game.input.stick.x = live ? x / REACH : 0;
    game.input.stick.z = live ? y / REACH : 0;
  };
  const end = (e: PointerEvent) => {
    if (e.pointerId !== pointer.current) return;
    pointer.current = null;
    setBase(null);
    game.input.stick.x = game.input.stick.z = 0;
  };

  return (
    <div className="touch">
      {mode === 'aim' && <AimZone game={game} />}
      {/* Só um botão importa: a tela inteira serve. */}
      {mode === 'tap' && <div className="aim-zone" onPointerDown={() => game.input.press()} />}
      {mode === 'move' && <div
        className="stick-zone"
        onPointerDown={(e) => {
          if (pointer.current !== null) return;
          pointer.current = e.pointerId;
          e.currentTarget.setPointerCapture(e.pointerId);
          setBase({ x: e.clientX, y: e.clientY });
          setKnob({ x: 0, y: 0 });
        }}
        onPointerMove={(e) => {
          if (e.pointerId === pointer.current && base) move(e, base);
        }}
        onPointerUp={end}
        onPointerCancel={end}
      >
        {base && (
          <div className="stick" style={{ left: base.x, top: base.y }}>
            <i style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }} />
          </div>
        )}
      </div>}
      <button className="pad pad-act" onPointerDown={() => game.input.press()}>
        {label}
      </button>
    </div>
  );
}
