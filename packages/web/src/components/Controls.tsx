import type { MinigameId } from '@juns/engine';
import { INFO, type Control, type Key, type Letter } from '../game/minigames';
import { t, useT } from '../i18n';
import { useHud } from '../store';

const keyName = (k: Key) => (k.length === 1 ? k : t(k as Exclude<Key, Letter>));

function keysOf(c: Control, touch: boolean, pad: boolean) {
  if (touch) return t(c.touch);
  if (pad) return <kbd className="round-key">{c.pad}</kbd>;
  return c.keys.map((k) => <kbd key={k}>{keyName(k)}</kbd>);
}

/** Os controles de um minijogo, separados por papel quando há mais de um. */
export function Controls({ minigame, touch }: { minigame: MinigameId; touch: boolean }) {
  useT();
  const pad = useHud((s) => s.pad);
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
                <dt>{keysOf(c, touch, pad)}</dt>
                <dd>{t(c.does)}</dd>
              </div>
            ))}
        </dl>
      ))}
    </div>
  );
}
