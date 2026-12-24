import type { MinigameId } from '@juns/engine';
import { INFO, type Key } from '../game/minigames';
import { t, useT } from '../i18n';

const keyName = (k: Key) => (k.length === 1 ? k : t(k as Exclude<Key, 'W' | 'A' | 'S' | 'D'>));

/** Os controles de um minijogo, separados por papel quando há mais de um. */
export function Controls({ minigame, touch }: { minigame: MinigameId; touch: boolean }) {
  useT();
  const { controls } = INFO[minigame];
  const roles = [...new Set(controls.map((c) => c.role))];
  return (
    <div className="controls">
      {roles.map((role) => (
        <dl key={role ?? ''}>
          {role && <dt className="role-name">{t(role)}</dt>}
          {controls
            .filter((c) => c.role === role)
            .map((c) => (
              <div key={c.does}>
                <dt>{touch ? t(c.touch) : c.keys.map((k) => <kbd key={k}>{keyName(k)}</kbd>)}</dt>
                <dd>{t(c.does)}</dd>
              </div>
            ))}
        </dl>
      ))}
    </div>
  );
}
