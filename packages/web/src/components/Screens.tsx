import { useEffect, useRef } from 'react';
import type { Game } from '../game/game';
import { useHud } from '../store';
import { Controls } from './Controls';

export function ResultScreen({ game }: { game: Game }) {
  const players = useHud((s) => s.players);
  const final = useHud((s) => s.screen === 'final');
  const round = useHud((s) => s.round);
  const room = useHud((s) => s.room);
  const waiting = room !== null && !room.host;
  const primary = useRef<HTMLButtonElement>(null);
  useEffect(() => primary.current?.focus(), []);
  const table = [...players].sort((a, b) => a.place - b.place);
  const champion = table[0];
  if (!champion) return null;
  return (
    <div className="veil side">
      <section className="plate result" aria-labelledby="result-title">
        <h2 id="result-title">
          {final ? (champion.you ? 'Você venceu a partida!' : `${champion.name} venceu a partida`) : `Fim da rodada ${round}`}
        </h2>
        <ol className="table">
          {table.map((p) => (
            <li key={p.id} className={p.you ? 'you' : ''} style={{ '--c': p.color } as React.CSSProperties}>
              <span className="swatch" />
              <span className="table-name">{p.name}</span>
              <span className="gained">{p.gained > 0 ? `+${p.gained}` : ''}</span>
              <strong>{p.points}</strong>
            </li>
          ))}
        </ol>
        <div className="actions">
          {waiting ? (
            <p className="waiting" role="status">
              {room.reconnecting ? 'Reconectando…' : 'Esperando o anfitrião continuar'}
            </p>
          ) : (
            <button ref={primary} className="push" onClick={() => (final ? game.rematch() : game.nextRound())}>
              {final ? 'Jogar de novo' : 'Próxima rodada'}
            </button>
          )}
          {room?.host ? (
            <button className="plain" onClick={() => game.backToLobby()}>
              Voltar à sala
            </button>
          ) : (
            <button className="plain" onClick={() => game.toMenu()}>
              {room ? 'Sair da sala' : 'Voltar ao menu'}
            </button>
          )}
        </div>
      </section>
    </div>
  );
}

export function PauseScreen({ game }: { game: Game }) {
  const touch = useHud((s) => s.touch);
  const room = useHud((s) => s.room);
  const primary = useRef<HTMLButtonElement>(null);
  useEffect(() => primary.current?.focus(), []);
  return (
    <div className="veil">
      <section className="plate result" aria-labelledby="pause-title">
        <h2 id="pause-title">{room ? `Sala ${room.code}` : 'Pausado'}</h2>
        {room && <p className="small">A partida continua enquanto este aviso está aberto.</p>}
        <Controls touch={touch} />
        <div className="actions">
          <button ref={primary} className="push" onClick={() => game.togglePause()}>
            Continuar
          </button>
          <button className="plain" onClick={() => game.toMenu()}>
            {room ? (room.host ? 'Fechar sala' : 'Sair da sala') : 'Voltar ao menu'}
          </button>
        </div>
      </section>
    </div>
  );
}
