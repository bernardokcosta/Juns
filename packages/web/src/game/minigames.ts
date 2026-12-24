import type { MinigameId } from '@juns/engine';
import eletroima from '../assets/eletroima.webp';
import linha from '../assets/linha.webp';

export interface Control {
  /** Quando o minijogo tem papéis diferentes. */
  role?: string;
  keys: string[];
  touch: string;
  does: string;
}

export interface MinigameInfo {
  name: string;
  /** A regra inteira. Se não couber aqui, o minijogo está complicado demais. */
  rule: string;
  image: string;
  controls: Control[];
}

const WASD = ['W', 'A', 'S', 'D'];

export const INFO: Readonly<Record<MinigameId, MinigameInfo>> = {
  eletroima: {
    name: 'Eletroímã',
    rule: 'Quem estiver com o peso quando o ímã ligar, morre. Encoste em alguém para passar.',
    image: eletroima,
    controls: [
      { keys: WASD, touch: 'Lado esquerdo', does: 'Correr' },
      { keys: ['Espaço'], touch: 'Botão vermelho', does: 'Dar o bote: agarra com o peso, empurra sem ele' },
    ],
  },
  linha: {
    name: 'Linha de Tiro',
    rule: 'Um tem o fuzil. Os outros precisam chegar até ele. Quem levar tiro, morre.',
    image: linha,
    controls: [
      { role: 'Correndo', keys: WASD, touch: 'Lado esquerdo', does: 'Correr. Parado, você se abaixa' },
      { role: 'Correndo', keys: ['Espaço'], touch: 'Botão vermelho', does: 'Mergulhar' },
      { role: 'Com o fuzil', keys: ['Mouse'], touch: 'Arrastar o dedo', does: 'Mirar' },
      { role: 'Com o fuzil', keys: ['Clique'], touch: 'Botão vermelho', does: 'Atirar' },
    ],
  },
};
