import { MINIGAME_IDS, type MinigameId } from '@juns/engine';
import { INFO } from '../game/minigames';
import { ROUND_CHOICES, type MatchPlan } from '../game/plan';

/** Resumo do plano em uma frase, para quem monta e para quem só assiste à escolha. */
export function planText({ pool, rounds }: MatchPlan): string {
  const what = pool.length === 1 ? `Só ${INFO[pool[0]!].name}` : `Sorteio entre ${pool.length} minijogos`;
  return `${what}, ${rounds} rodadas`;
}

/** Quais minijogos entram. Sem `onPlan`, só mostra a escolha do anfitrião. */
export function PoolPicker({ plan, onPlan }: { plan: MatchPlan; onPlan?: (plan: MatchPlan) => void }) {
  const draw = plan.pool.length > 1;
  const pick = (id: MinigameId) => {
    if (!onPlan) return;
    if (!draw) return onPlan({ ...plan, pool: [id] });
    const pool = MINIGAME_IDS.filter((g) => (g === id ? !plan.pool.includes(g) : plan.pool.includes(g)));
    // Sorteio precisa de pelo menos dois.
    if (pool.length > 1) onPlan({ ...plan, pool });
  };
  return (
    <fieldset className="pool" disabled={!onPlan}>
      <legend className="sr-only">Minijogos da partida</legend>
      {onPlan && (
        <div className="modes">
          <label className={draw ? 'on' : ''}>
            <input type="radio" name="mode" checked={draw} onChange={() => onPlan({ ...plan, pool: [...MINIGAME_IDS] })} />
            Sortear minijogos
          </label>
          <label className={draw ? '' : 'on'}>
            <input type="radio" name="mode" checked={!draw} onChange={() => onPlan({ ...plan, pool: [plan.pool[0]!] })} />
            Escolher um só
          </label>
        </div>
      )}
      <div className="cards">
        {MINIGAME_IDS.map((id) => {
          const on = plan.pool.includes(id);
          const locked = draw && on && plan.pool.length === 2;
          return (
            <label key={id} className={`card${on ? ' on' : ''}${locked || !onPlan ? ' fixed' : ''}`}>
              <input type={draw ? 'checkbox' : 'radio'} name="pool" checked={on} disabled={locked} onChange={() => pick(id)} />
              <img src={INFO[id].image} alt="" width={640} height={400} />
              <span className="card-name">{INFO[id].name}</span>
              <span className="card-rule">{INFO[id].rule}</span>
              {on && <span className="card-mark">{draw ? 'No sorteio' : 'Escolhido'}</span>}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

export function RoundsPicker({ plan, onPlan }: { plan: MatchPlan; onPlan: (plan: MatchPlan) => void }) {
  return (
    <fieldset className="field">
      <legend>Rodadas</legend>
      <div className="counts">
        {ROUND_CHOICES.map((n) => (
          <label key={n} className={`count${n === plan.rounds ? ' on' : ''}`}>
            <input type="radio" name="rounds" checked={n === plan.rounds} onChange={() => onPlan({ ...plan, rounds: n })} />
            {n}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
