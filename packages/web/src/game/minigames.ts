import type { MinigameId } from '@juns/engine';
import eletroima from '../assets/eletroima.webp';
import linha from '../assets/linha.webp';
import triagem from '../assets/triagem.webp';
import type { TextKey } from '../i18n';

/** Uma letra do teclado ou um texto a traduzir. */
export type Letter = 'W' | 'A' | 'S' | 'D' | 'E';
export type Key = Letter | TextKey;

export interface Control {
  /** Quando o minijogo tem papéis diferentes. */
  role?: TextKey;
  keys: readonly Key[];
  /** No controle: a alavanca esquerda ou um botão. */
  pad: 'L' | 'A' | 'B';
  touch: TextKey;
  does: TextKey;
}

export interface MinigameInfo {
  name: TextKey;
  /** A regra inteira. Se não couber aqui, o minijogo está complicado demais. */
  rule: TextKey;
  image: string;
  controls: Control[];
}

const WASD = ['W', 'A', 'S', 'D'] as const;

export const INFO: Readonly<Record<MinigameId, MinigameInfo>> = {
  eletroima: {
    name: 'imaName',
    rule: 'imaRule',
    image: eletroima,
    controls: [
      { keys: WASD, pad: 'L', touch: 'touchLeft', does: 'run' },
      { keys: ['space'], pad: 'A', touch: 'touchButton', does: 'lunge' },
    ],
  },
  linha: {
    name: 'linhaName',
    rule: 'linhaRule',
    image: linha,
    controls: [
      { role: 'roleRun', keys: WASD, pad: 'L', touch: 'touchLeft', does: 'runDuck' },
      { role: 'roleRun', keys: ['space'], pad: 'A', touch: 'touchButton', does: 'dive' },
      { role: 'roleRun', keys: ['E'], pad: 'B', touch: 'touchSmall', does: 'shove' },
      { role: 'roleGun', keys: ['mouse'], pad: 'L', touch: 'touchDrag', does: 'aim' },
      { role: 'roleGun', keys: ['click'], pad: 'A', touch: 'touchButton', does: 'shoot' },
    ],
  },
  triagem: {
    name: 'triName',
    rule: 'triRule',
    image: triagem,
    controls: [{ keys: ['space'], pad: 'A', touch: 'touchButton', does: 'burnHint' }],
  },
};
