import type { MinigameId } from '@juns/engine';
import { INFO } from '../game/minigames';

/** Os controles de um minijogo, separados por papel quando há mais de um. */
export function Controls({ minigame, touch }: { minigame: MinigameId; touch: boolean }) {
  const { controls } = INFO[minigame];
  const roles = [...new Set(controls.map((c) => c.role))];
  return (
    <div className="controls">
      {roles.map((role) => (
        <dl key={role ?? ''}>
          {role && <dt className="role-name">{role}</dt>}
          {controls
            .filter((c) => c.role === role)
            .map((c) => (
              <div key={c.does}>
                <dt>{touch ? c.touch : c.keys.map((k) => <kbd key={k}>{k}</kbd>)}</dt>
                <dd>{c.does}</dd>
              </div>
            ))}
        </dl>
      ))}
    </div>
  );
}
