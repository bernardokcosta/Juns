import { useRef, useState } from 'react';
import { MAX_GAME_ROUNDS, MINIGAME_IDS, type MinigameId } from '@juns/engine';
import { INFO } from '../game/minigames';
import type { MatchPlan } from '../game/plan';
import { useT } from '../i18n';
import { fit } from './fit';

function Rounds({ value, onChange }: { value: number; onChange?: (n: number) => void }) {
  const t = useT();
  return (
    <div className="rounds">
      <span>{t('rounds')}</span>
      {onChange ? (
        <div className="stepper">
          <button type="button" aria-label={t('fewer')} disabled={value <= 1} onClick={() => onChange(value - 1)}>
            −
          </button>
          <output>{value}</output>
          <button type="button" aria-label={t('more')} disabled={value >= MAX_GAME_ROUNDS} onClick={() => onChange(value + 1)}>
            +
          </button>
        </div>
      ) : (
        <output>{value}</output>
      )}
    </div>
  );
}

/**
 * Um minijogo em destaque e todos os outros em miniatura, para caberem dez na tela.
 * Sem `onPlan`, só mostra a escolha do anfitrião.
 */
export function GamePicker({ plan, onPlan }: { plan: MatchPlan; onPlan?: (plan: MatchPlan) => void }) {
  const t = useT();
  const several = plan.pool.length > 1;
  const [looking, setLooking] = useState<MinigameId>(plan.pool[0]!);
  const lastPool = useRef<MinigameId[]>([...MINIGAME_IDS]);
  if (several) lastPool.current = plan.pool;
  const shown = onPlan && !several ? plan.pool[0]! : looking;
  const info = INFO[shown];

  const look = (id: MinigameId) => {
    setLooking(id);
    if (onPlan && !several) onPlan({ ...plan, pool: [id] });
  };
  const toggle = (id: MinigameId) => {
    setLooking(id);
    onPlan?.({ ...plan, pool: MINIGAME_IDS.filter((g) => plan.pool.includes(g) !== (g === id)) });
  };

  return (
    <div className="pool">
      {onPlan && (
        <div className="modes">
          <label className={several ? 'on' : ''}>
            <input type="radio" name="mode" checked={several} onChange={() => onPlan({ ...plan, pool: lastPool.current })} />
            {t('several')}
          </label>
          <label className={several ? '' : 'on'}>
            <input type="radio" name="mode" checked={!several} onChange={() => onPlan({ ...plan, pool: [shown] })} />
            {t('justOne')}
          </label>
        </div>
      )}
      <section className="feature" aria-live="polite">
        <img key={shown} src={info.image} alt="" width={640} height={400} />
        <div className="feature-text">
          <h3>{t(info.name)}</h3>
          <p>{t(info.rule)}</p>
          {plan.pool.includes(shown) && (
            <Rounds
              value={plan.rounds[shown]}
              onChange={onPlan && ((n) => onPlan({ ...plan, rounds: { ...plan.rounds, [shown]: n } }))}
            />
          )}
        </div>
      </section>
      <ul className="thumbs">
        {MINIGAME_IDS.map((id) => {
          const on = plan.pool.includes(id);
          return (
            <li key={id} className={`thumb${on ? ' on' : ''}${id === shown ? ' shown' : ''}`}>
              <button type="button" aria-pressed={id === shown} onClick={() => look(id)}>
                <img src={INFO[id].image} alt="" width={640} height={400} />
                <span className="thumb-name" style={fit(t(INFO[id].name))}>{t(INFO[id].name)}</span>
              </button>
              {on && <span className="thumb-rounds">{plan.rounds[id]}×</span>}
              {onPlan && several && (
                <label className="tick">
                  {/* Vários precisa de pelo menos dois. */}
                  <input
                    type="checkbox"
                    checked={on}
                    disabled={on && plan.pool.length === 2}
                    aria-label={`${t(INFO[id].name)}: ${t('inMatch')}`}
                    onChange={() => toggle(id)}
                  />
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M5 12.5l5 5L19.5 7" />
                  </svg>
                </label>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
