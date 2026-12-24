import { useState, type FormEvent } from 'react';
import type { Game } from '../game/game';
import { NAME_LENGTH } from '../game/roster';
import { saveCount, savedCount, savedName, savedPlan, savePlan } from '../game/settings';
import { recall, remember } from '../game/storage';
import { cleanCode, cleanName, CODE_LENGTH } from '../net/protocol';
import { useHud } from '../store';
import { CountPicker } from './CountPicker';
import { planText, PoolPicker, RoundsPicker } from './PlanPicker';

/** Código que veio no convite. Fica depois do #, que o navegador não manda para o servidor. */
function invitedCode(): string {
  return cleanCode(new URLSearchParams(location.hash.slice(1)).get('sala') ?? '');
}

export function Menu({ game }: { game: Game }) {
  const [name, setName] = useState(() => recall('name') ?? '');
  const [code, setCode] = useState(invitedCode);
  const joining = useHud((s) => s.joining);
  const notice = useHud((s) => s.notice);

  const rename = (value: string) => {
    setName(value);
    remember('name', cleanName(value, ''));
  };
  const join = (e: FormEvent) => {
    e.preventDefault();
    if (code.length === CODE_LENGTH) void game.joinRoom(savedName('Visita'), code);
  };

  return (
    <section className="menu">
      <h1 className="logo">JUNS</h1>
      <p className="pitch">Minijogos para matar os amigos. Quem somar mais XP vence.</p>
      <div className="plate menu-plate">
        <label className="field">
          <span>Seu nome</span>
          <input
            value={name}
            maxLength={NAME_LENGTH}
            placeholder="Como os outros vão ver você"
            autoComplete="off"
            onChange={(e) => rename(e.target.value)}
          />
        </label>
        {notice && (
          <p className="warning" role="alert">
            {notice}
          </p>
        )}
        <div className="ways">
          <form className="way" onSubmit={join}>
            <h2>Com amigos</h2>
            <button
              className="push"
              type="button"
              disabled={joining}
              onClick={() => void game.createRoom(savedName('Anfitrião'), savedCount(), savedPlan())}
            >
              {joining ? 'Conectando…' : 'Criar sala'}
            </button>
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
              <button className="push steel small-push" type="submit" disabled={joining || code.length !== CODE_LENGTH}>
                Entrar
              </button>
            </div>
          </form>
          <div className="way">
            <h2>Sozinho</h2>
            <p>Monte uma partida contra bots e aprenda os minijogos.</p>
            <button className="push steel" type="button" disabled={joining} onClick={() => game.openSetup(true)}>
              Montar partida
            </button>
          </div>
        </div>
        <p className="small">Contém violência e sangue.</p>
      </div>
    </section>
  );
}

/** Montar uma partida contra bots. */
export function Setup({ game }: { game: Game }) {
  const [plan, setPlan] = useState(savedPlan);
  const [count, setCount] = useState(savedCount);
  const change = (next: typeof plan) => {
    setPlan(next);
    savePlan(next);
  };
  return (
    <div className="board">
      <section className="plate board-plate" aria-labelledby="setup-title">
        <div className="board-main">
          <h2 id="setup-title">Monte a partida</h2>
          <PoolPicker plan={plan} onPlan={change} />
        </div>
        <div className="board-side">
          <RoundsPicker plan={plan} onPlan={change} />
          <CountPicker
            count={count}
            onPick={(n) => {
              setCount(n);
              saveCount(n);
            }}
          />
          <p className="small">{planText(plan)}. A colocação em cada uma vale XP.</p>
          <div className="actions stack">
            <button className="push" onClick={() => game.start(savedName('Você'), count, plan)}>
              Começar partida
            </button>
            <button className="plain" onClick={() => game.openSetup(false)}>
              Voltar ao menu
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
