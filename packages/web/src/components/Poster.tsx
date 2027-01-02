import { useEffect, useState } from 'react';
import { REEL_SECONDS, type MinigameId } from '@juns/engine';
import type { Game } from '../game/game';
import { INFO } from '../game/minigames';
import { useT } from '../i18n';
import { useHud } from '../store';
import { Controls } from './Controls';
import { fit } from './fit';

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

/** Antes de cada minijogo: o que vai ser jogado, a regra em uma frase e os controles. Com `leaving`, ele só termina de subir. */
export function Poster({ game, seconds, leaving }: { game: Game; seconds: number; leaving: boolean }) {
  const t = useT();
  const minigame = useHud((s) => s.minigame);
  const drawn = useHud((s) => s.drawn);
  const spot = useHud((s) => s.game);
  const games = useHud((s) => s.games);
  const rounds = useHud((s) => s.rounds);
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
    if (!alone || leaving) return;
    const skip = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.code === 'Enter') game.skipPoster();
    };
    window.addEventListener('keydown', skip);
    return () => window.removeEventListener('keydown', skip);
  }, [alone, leaving, game]);
  const info = INFO[minigame];
  return (
    <section className={`poster${landed ? ' landed' : ''}${leaving ? ' leaving' : ''}`} aria-live="polite">
      {spins ? <Reel drawn={drawn} last={minigame} /> : <img className="poster-image" src={info.image} alt="" />}
      <div className="poster-text">
        {games > 1 && <p className="poster-round">{t('gameOf', { n: spot, total: games })}</p>}
        {landed ? (
          <>
            <h2 style={fit(t(info.name))}>{t(info.name)}</h2>
            <p className="poster-rule">{t(info.rule)}</p>
            <p className="poster-round">
              {t('rounds')}: {rounds}
            </p>
            <Controls minigame={minigame} touch={touch} />
            {alone && (
              <button className="plain" disabled={leaving} onClick={() => game.skipPoster()}>
                {t('skip')}
              </button>
            )}
          </>
        ) : (
          <h2 style={fit(t('drawing'))}>{t('drawing')}</h2>
        )}
      </div>
      <i className="gauge poster-time" aria-hidden="true">
        <b style={{ animationDuration: `${seconds}s` }} />
      </i>
    </section>
  );
}
