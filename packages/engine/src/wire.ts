/** Peças comuns para levar entradas e estados pela rede em poucos bytes. */
import type { PlayerInput } from './types';

/** Arredonda para 3 casas e tira o zero negativo, que o JSON não guarda. */
export function round3(n: number): number {
  return Math.round(n * 1000) / 1000 + 0;
}

export function readNumber(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error('pacote inválido: número');
  return value;
}

export function readInt(value: unknown, min: number, max: number): number {
  const n = readNumber(value);
  if (!Number.isInteger(n) || n < min || n > max) throw new Error('pacote inválido: inteiro');
  return n;
}

export function readList(value: unknown, min: number, max = min): unknown[] {
  if (!Array.isArray(value) || value.length < min || value.length > max) throw new Error('pacote inválido: lista');
  return value;
}

/** [direção x, direção z, mira ou null, botões], em centésimos. */
export type PackedInput = [number, number, number | null, number];

const ACTION = 1;
const HOLD = 2;

export function packInput(input: PlayerInput): PackedInput {
  return [
    Math.round(input.moveX * 100) + 0,
    Math.round(input.moveZ * 100) + 0,
    input.aim === null ? null : Math.round(input.aim * 100) + 0,
    (input.action ? ACTION : 0) | (input.hold ? HOLD : 0),
  ];
}

export function unpackInput(data: unknown): PlayerInput {
  const [x, z, aim, buttons] = readList(data, 4);
  const flags = readInt(buttons, 0, 3);
  return {
    moveX: readInt(x, -100, 100) / 100,
    moveZ: readInt(z, -100, 100) / 100,
    aim: aim === null ? null : readInt(aim, -1000, 1000) / 100,
    action: (flags & ACTION) !== 0,
    hold: (flags & HOLD) !== 0,
  };
}
