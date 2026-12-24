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

/** [direção x, direção z, mira ou null, botão 0 ou 1], os três primeiros em centésimos. */
export type PackedInput = [number, number, number | null, number];

export function packInput(input: PlayerInput): PackedInput {
  return [
    Math.round(input.moveX * 100) + 0,
    Math.round(input.moveZ * 100) + 0,
    input.aim === null ? null : Math.round(input.aim * 100) + 0,
    input.action ? 1 : 0,
  ];
}

export function unpackInput(data: unknown): PlayerInput {
  const [x, z, aim, button] = readList(data, 4);
  return {
    moveX: readInt(x, -100, 100) / 100,
    moveZ: readInt(z, -100, 100) / 100,
    aim: aim === null ? null : readInt(aim, -1000, 1000) / 100,
    action: readInt(button, 0, 1) === 1,
  };
}
