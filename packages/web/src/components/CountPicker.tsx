import { MAX_PLAYERS, MIN_PLAYERS } from '@juns/engine';
import { useT } from '../i18n';

export const COUNTS = Array.from({ length: MAX_PLAYERS - MIN_PLAYERS + 1 }, (_, i) => MIN_PLAYERS + i);

/** Quantos jogam ao todo. `least` trava as opções menores que o número de pessoas na sala. */
export function CountPicker({ count, least = 0, onPick }: { count: number; least?: number; onPick: (n: number) => void }) {
  const t = useT();
  return (
    <fieldset className="field">
      <legend>{t('players')}</legend>
      <div className="counts">
        {COUNTS.map((n) => (
          <label key={n} className={`count${n === count ? ' on' : ''}${n < least ? ' off' : ''}`}>
            <input type="radio" name="count" checked={n === count} disabled={n < least} onChange={() => onPick(n)} />
            {n}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
