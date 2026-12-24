import { useEffect, useRef } from 'react';
import type { Game } from '../game/game';

/** Ângulo do ponteiro, de -62 (folga) a 62 graus (ligado). */
function needleAngle(game: Game): number {
  const { magnet } = game.session.state;
  const t = Math.min(1, magnet.t / magnet.duration);
  switch (magnet.phase) {
    case 'scavenge':
      return -62 + t * 70;
    case 'aim':
      return 8 + t * 24;
    case 'pull':
      return 47 + Math.sin(performance.now() / 34) * 7;
    default:
      return -62;
  }
}

function arc(from: number, to: number, r: number): string {
  const p = (deg: number) => {
    const a = ((deg - 90) * Math.PI) / 180;
    return `${(100 + Math.cos(a) * r).toFixed(1)} ${(98 + Math.sin(a) * r).toFixed(1)}`;
  };
  return `M${p(from)} A${r} ${r} 0 0 1 ${p(to)}`;
}

/** Amperímetro: mostra quanto falta para o ímã ligar. */
export function Gauge({ game }: { game: Game }) {
  const needle = useRef<SVGGElement>(null);
  useEffect(() => {
    let shown = -62;
    const update = (g: Game) => {
      shown += (needleAngle(g) - shown) * 0.22;
      needle.current?.setAttribute('transform', `rotate(${shown.toFixed(2)} 100 98)`);
    };
    game.onFrame.add(update);
    return () => void game.onFrame.delete(update);
  }, [game]);

  return (
    <svg className="gauge" viewBox="0 0 200 112" aria-hidden="true">
      <path d="M10 112 V98 A90 90 0 0 1 190 98 V112 Z" className="gauge-case" />
      <path d="M20 106 V98 A80 80 0 0 1 180 98 V106 Z" className="gauge-face" />
      <path d={arc(-62, 7, 62)} className="gauge-safe" />
      <path d={arc(9, 31, 62)} className="gauge-aim" />
      <path d={arc(33, 62, 62)} className="gauge-pull" />
      {Array.from({ length: 13 }, (_, i) => (
        <path key={i} d="M100 25 V31" className="gauge-tick" transform={`rotate(${-62 + i * 10.33} 100 98)`} />
      ))}
      <g ref={needle} transform="rotate(-62 100 98)">
        <path d="M98 98 L99.4 34 H100.6 L102 98 Z" className="gauge-needle" />
      </g>
      <circle cx="100" cy="98" r="8" className="gauge-pin" />
    </svg>
  );
}
