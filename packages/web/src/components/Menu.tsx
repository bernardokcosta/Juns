import { useState, type FormEvent } from 'react';
import type { Game } from '../game/game';
import { NAME_LENGTH } from '../game/roster';
import { recall, remember } from '../game/storage';
import { cleanCode, cleanName, CODE_LENGTH } from '../net/protocol';
import { useHud } from '../store';
import { Controls } from './Controls';
import { COUNTS, CountPicker } from './CountPicker';

/** Código que veio no convite. Fica depois do #, que o navegador não manda para o servidor. */
function invitedCode(): string {
  return cleanCode(new URLSearchParams(location.hash.slice(1)).get('sala') ?? '');
}

export function Menu({ game }: { game: Game }) {
  const [name, setName] = useState(() => recall('name') ?? '');
  const [code, setCode] = useState(invitedCode);
  const [count, setCount] = useState(() => {
    const saved = Number(recall('count'));
    return COUNTS.includes(saved) ? saved : 4;
  });
  const touch = useHud((s) => s.touch);
  const joining = useHud((s) => s.joining);
  const notice = useHud((s) => s.notice);

  const save = (fallback: string) => {
    const clean = cleanName(name, '');
    remember('name', clean);
    remember('count', String(count));
    return clean || fallback;
  };
  const join = (e: FormEvent) => {
    e.preventDefault();
    if (code.length === CODE_LENGTH) void game.joinRoom(save('Visita'), code);
  };

  return (
    <section className="menu">
      <h1 className="logo">JUNS</h1>
      <div className="plate menu-plate">
        <h2>Eletroímã</h2>
        <p className="rule">
          Alguém está acorrentado a um peso de ferro. Quando o ímã ligar, essa pessoa morre. Encoste em outra para passar o peso.
        </p>
        <label className="field">
          <span>Seu nome</span>
          <input
            value={name}
            maxLength={NAME_LENGTH}
            placeholder="Como os outros vão ver você"
            autoComplete="off"
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        {notice && (
          <p className="warning" role="alert">
            {notice}
          </p>
        )}
        <div className="ways">
          <form className="way" onSubmit={join}>
            <h3>Com amigos</h3>
            <div className="join">
              <label className="field">
                <span>Código da sala</span>
                <input
                  className="code-input"
                  value={code}
                  autoComplete="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  onChange={(e) => setCode(cleanCode(e.target.value))}
                />
              </label>
              <button className="push small-push" type="submit" disabled={joining || code.length !== CODE_LENGTH}>
                Entrar
              </button>
            </div>
            <button
              className="push steel"
              type="button"
              disabled={joining}
              onClick={() => void game.createRoom(save('Anfitrião'), count)}
            >
              {joining ? 'Conectando…' : 'Criar sala'}
            </button>
          </form>
          <div className="way">
            <h3>Sozinho</h3>
            <CountPicker count={count} onPick={setCount} />
            <button className="push" type="button" disabled={joining} onClick={() => game.start(save('Você'), count)}>
              Jogar contra bots
            </button>
          </div>
        </div>
        <Controls touch={touch} />
        <p className="small">Contém violência e sangue.</p>
      </div>
    </section>
  );
}
