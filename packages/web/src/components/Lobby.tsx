import { useState } from 'react';
import { roundsFor } from '@juns/engine';
import type { Game } from '../game/game';
import { COLORS } from '../game/roster';
import { useHud } from '../store';
import { CountPicker } from './CountPicker';

function inviteLink(code: string): string {
  return `${location.origin}${location.pathname}#sala=${code}`;
}

export function Lobby({ game }: { game: Game }) {
  const room = useHud((s) => s.room);
  const [copied, setCopied] = useState<'yes' | 'no' | null>(null);
  if (!room) return null;
  const host = room.members.find((m) => m.id === room.hostId);
  const bots = Math.max(0, room.count - room.members.length);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(inviteLink(room.code));
      setCopied('yes');
    } catch {
      setCopied('no');
    }
  };

  return (
    <section className="menu">
      <h1 className="logo">JUNS</h1>
      <div className="plate menu-plate">
        <div className="code-row">
          <div>
            <h2>Sala</h2>
            <p className="code">{room.code}</p>
          </div>
          <button className="push green" onClick={() => void copy()}>
            {copied === 'yes' ? 'Convite copiado' : 'Copiar convite'}
          </button>
        </div>
        {copied === 'no' && <p className="warning">O navegador não deixou copiar. Passe o código da sala para seus amigos.</p>}
        <ul className="people">
          {room.members.map((m) => (
            <li key={m.id} style={{ '--c': COLORS[m.seat] } as React.CSSProperties}>
              <span className="swatch" />
              <span className="table-name">{m.name}</span>
              <span className="role">
                {[m.id === room.youId && 'você', m.id === room.hostId && 'anfitrião'].filter(Boolean).join(', ')}
              </span>
            </li>
          ))}
          {bots > 0 && (
            <li className="bots">
              <span className="swatch" />
              <span>{bots === 1 ? 'Mais 1 bot' : `Mais ${bots} bots`}</span>
            </li>
          )}
        </ul>
        {room.host && (
          <CountPicker count={room.count} least={room.members.length} onPick={(n) => game.setRoomCount(n)} />
        )}
        <p className="small">Vence quem somar mais pontos em {roundsFor(room.count)} rodadas.</p>
        <div className="actions">
          {room.host ? (
            <button className="push" onClick={() => game.startRoom()}>
              Começar partida
            </button>
          ) : (
            <p className="waiting" role="status">
              {room.reconnecting ? 'Reconectando…' : `Esperando ${host?.name ?? 'o anfitrião'} começar`}
            </p>
          )}
          <button className="plain" onClick={() => game.toMenu()}>
            {room.host ? 'Fechar sala' : 'Sair da sala'}
          </button>
        </div>
      </div>
    </section>
  );
}
