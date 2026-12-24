import { useRef, useState, type PointerEvent } from 'react';
import type { Game } from '../game/game';

const REACH = 52;

export function TouchControls({ game, label }: { game: Game; label: string }) {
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
      <div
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
      </div>
      <button className="pad pad-act" onPointerDown={() => game.input.press()}>
        {label}
      </button>
    </div>
  );
}
