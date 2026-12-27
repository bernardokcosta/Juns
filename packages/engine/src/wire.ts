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

/** Mira em décimos de milésimo de radiano: a 40 m um erro de um centésimo já erra a pessoa. */
const AIM = 10_000;

/** [direção x, direção z, mira ou null, botões, inclinação]; as direções em centésimos, 1 é ação e 2 é empurrar. */
export type PackedInput = [number, number, number | null, number, number];

export function packInput(input: PlayerInput): PackedInput {
  return [
    Math.round(input.moveX * 100) + 0,
    Math.round(input.moveZ * 100) + 0,
    input.aim === null ? null : Math.round(input.aim * AIM) + 0,
    (input.action ? 1 : 0) | (input.push ? 2 : 0),
    Math.round(input.tilt * AIM) + 0,
  ];
}

export function unpackInput(data: unknown): PlayerInput {
  const [x, z, aim, pressed, tilt] = readList(data, 5);
  const buttons = readInt(pressed, 0, 3);
  return {
    moveX: readInt(x, -100, 100) / 100,
    moveZ: readInt(z, -100, 100) / 100,
    aim: aim === null ? null : readInt(aim, -10 * AIM, 10 * AIM) / AIM,
    tilt: readInt(tilt, -2 * AIM, 2 * AIM) / AIM,
    action: (buttons & 1) !== 0,
    push: (buttons & 2) !== 0,
  };
}
