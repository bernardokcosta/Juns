import { useEffect, useRef, useState } from 'react';
import { Hud } from './components/Hud';
import { Lobby } from './components/Lobby';
import { Menu, Setup } from './components/Menu';
import { PauseScreen, ResultScreen } from './components/Screens';
import { Game } from './game/game';
import { useHud } from './store';

export function App() {
  const stage = useRef<HTMLDivElement>(null);
  const [game, setGame] = useState<Game | null>(null);
  const screen = useHud((s) => s.screen);
  const paused = useHud((s) => s.paused);
  const error = useHud((s) => s.error);

  useEffect(() => {
    if (!stage.current) return;
    let created: Game | null = null;
    let gone = false;
    const open = () => {
      if (gone || !stage.current) return;
      try {
        created = new Game(stage.current);
        setGame(created);
      } catch (cause) {
        console.error(cause);
        useHud.setState({
          error: 'O navegador não conseguiu abrir o 3D. Ative a aceleração de hardware nas configurações dele e recarregue a página.',
        });
      }
    };
    // Os avisos no chão e os números das roupas são desenhados com esta fonte.
    void document.fonts.load('40px "Saira Stencil One"', 'NÃO 0').then(open, open);
    return () => {
      gone = true;
      created?.dispose();
    };
  }, []);

  // Só em desenvolvimento, para inspecionar a partida pelo console.
  useEffect(() => {
    if (import.meta.env.DEV) (window as unknown as { game: Game | null }).game = game;
  }, [game]);

  return (
    <main className="app">
      <div className="stage" ref={stage} />
      {error && <p className="plate notice">{error}</p>}
      {game && screen === 'menu' && <Menu game={game} />}
      {game && screen === 'setup' && <Setup game={game} />}
      {game && screen === 'lobby' && <Lobby game={game} />}
      {game && (screen === 'play' || screen === 'round' || screen === 'final') && <Hud game={game} />}
      {game && (screen === 'round' || screen === 'final') && <ResultScreen game={game} />}
      {game && paused && <PauseScreen game={game} />}
    </main>
  );
}
