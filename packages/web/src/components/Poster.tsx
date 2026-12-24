import { useEffect, useState } from 'react';
import type { MinigameId } from '@juns/engine';
import type { Game } from '../game/game';
import { INFO } from '../game/minigames';
import { REEL_SECONDS } from '../game/session';
import { useHud } from '../store';
import { Controls } from './Controls';

const FACES = 13;

/** Fita do sorteio: passa pelos minijogos e trava no que saiu. */
function Reel({ drawn, last }: { drawn: readonly MinigameId[]; last: MinigameId }) {
  const at = drawn.indexOf(last);
  const faces = Array.from({ length: FACES }, (_, i) => drawn[(at + FACES - 1 - i) % drawn.length]!);
  const [going, setGoing] = useState(false);
  useEffect(() => {
    // Dois quadros, para o navegador pintar a posição inicial antes de animar.
    let second = 0;
    const first = requestAnimationFrame(() => (second = requestAnimationFrame(() => setGoing(true))));
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, []);
  return (
    <div className="reel" aria-hidden="true">
      <div className="reel-strip" style={{ transform: `translateY(${going ? (-100 * (FACES - 1)) / FACES : 0}%)`, transitionDuration: `${REEL_SECONDS}s` }}>
        {faces.map((id, i) => (
          <img key={i} src={INFO[id].image} alt="" />
        ))}
      </div>
    </div>
  );
}

/** Antes de cada rodada: o que vai ser jogado, a regra em uma frase e os controles. */
export function Poster({ game, seconds }: { game: Game; seconds: number }) {
  const minigame = useHud((s) => s.minigame);
  const drawn = useHud((s) => s.drawn);
  const round = useHud((s) => s.round);
  const total = useHud((s) => s.totalRounds);
  const touch = useHud((s) => s.touch);
  const alone = useHud((s) => s.room === null);
  const spins = drawn.length > 1 && seconds > REEL_SECONDS && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const [landed, setLanded] = useState(!spins);
  useEffect(() => {
    if (landed) return;
    const timer = setTimeout(() => setLanded(true), REEL_SECONDS * 1000);
    return () => clearTimeout(timer);
  }, [landed]);
  useEffect(() => {
    if (!alone) return;
    const skip = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.code === 'Enter') game.skipPoster();
    };
    window.addEventListener('keydown', skip);
    return () => window.removeEventListener('keydown', skip);
  }, [alone, game]);
  const info = INFO[minigame];
  return (
    <section className={`poster${landed ? ' landed' : ''}`} aria-live="polite">
      {spins ? <Reel drawn={drawn} last={minigame} /> : <img className="poster-image" src={info.image} alt="" />}
      <div className="poster-text">
        <p className="poster-round">
          Rodada {round} de {total}
        </p>
        {landed ? (
          <>
            <h2>{info.name}</h2>
            <p className="poster-rule">{info.rule}</p>
            <Controls minigame={minigame} touch={touch} />
            {alone && (
              <button className="plain" onClick={() => game.skipPoster()}>
                Pular
              </button>
            )}
          </>
        ) : (
          <h2>Sorteando…</h2>
        )}
      </div>
    </section>
  );
}
