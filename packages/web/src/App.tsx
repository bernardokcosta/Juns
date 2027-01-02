import { useEffect, useRef, useState } from 'react';
import { Hud } from './components/Hud';
import { Lobby } from './components/Lobby';
import { CallWait, Menu, Setup } from './components/Menu';
import { PauseScreen, ResultScreen } from './components/Screens';
import { Wardrobe } from './components/Wardrobe';
import { CornerButtons, FullScreenButton, SettingsPanel } from './components/Settings';
import { Game } from './game/game';
import { floorFont, t, useT } from './i18n';
import { useHud } from './store';
import type { Veyvox } from './veyvox/veyvox';

export function App({ call }: { call: Veyvox | null }) {
  const say = useT();
  const stage = useRef<HTMLDivElement>(null);
  const [game, setGame] = useState<Game | null>(null);
  const screen = useHud((s) => s.screen);
  const paused = useHud((s) => s.paused);
  const error = useHud((s) => s.error);
  const settings = useHud((s) => s.settings);
  const dressing = useHud((s) => s.dressing);
  // A cena aparece aos poucos, e só quando há o que ver.
  const [lit, setLit] = useState(false);
  useEffect(() => {
    if (!game) return;
    const look = () => {
      if (!game.view.ready) return;
      game.onFrame.delete(look);
      setLit(true);
    };
    game.onFrame.add(look);
    return () => void game.onFrame.delete(look);
  }, [game]);

  useEffect(() => {
    if (!stage.current) return;
    let created: Game | null = null;
    let gone = false;
    const open = () => {
      if (gone || !stage.current) return;
      try {
        created = new Game(stage.current, call);
        setGame(created);
      } catch (cause) {
        console.error(cause);
        useHud.setState({
          error: 'no3d',
        });
      }
    };
    // Os avisos no chão e os números das roupas são desenhados com esta fonte.
    // O respiro deixa o aviso de carregando aparecer: montar o jogo ocupa a página por um instante.
    const soon = () => setTimeout(open, 30);
    void floorFont().then(soon, soon);
    return () => {
      gone = true;
      created?.dispose();
    };
  }, [call]);

  // Só em desenvolvimento, para inspecionar a partida pelo console.
  useEffect(() => {
    if (import.meta.env.DEV) (window as unknown as { game: Game | null }).game = game;
  }, [game]);

  return (
    <main className="app">
      <div className={`stage${lit ? ' lit' : ''}`} ref={stage} />
      {!game && !error && (
        <div className="splash" role="status">
          <p className="logo">JUNS</p>
          <p>{say('loading')}</p>
          <i className="gauge busy" aria-hidden="true">
            <b />
          </i>
        </div>
      )}
      {error && <p className="plate notice">{t(error)}</p>}
      {game && dressing && <Wardrobe game={game} />}
      {game && !dressing && screen === 'menu' && (game.call ? <CallWait game={game} /> : <Menu game={game} />)}
      {game && screen === 'setup' && <Setup game={game} />}
      {game && !dressing && screen === 'lobby' && <Lobby game={game} />}
      {game && (screen === 'play' || screen === 'round' || screen === 'final') && <Hud game={game} />}
      {game && (screen === 'round' || screen === 'final') && <ResultScreen game={game} />}
      {game && paused && (settings ? <div className="veil" /> : <PauseScreen game={game} />)}
      {game && (screen === 'menu' || screen === 'setup' || screen === 'lobby') && (
        <div className="corner">
          {screen === 'menu' && !game.call && <FullScreenButton />}
          <CornerButtons game={game} />
        </div>
      )}
      {game && settings && <SettingsPanel game={game} />}
    </main>
  );
}
