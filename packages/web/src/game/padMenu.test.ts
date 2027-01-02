import { describe, expect, it } from 'vitest';
import { nearest, type Box } from './padMenu';

const box = (left: number, top: number, width = 100, height = 40): Box => ({ left, top, right: left + width, bottom: top + height });

describe('andar pelos menus com o controle', () => {
  const name = box(0, 0);
  const wardrobe = box(120, 0);
  const create = box(0, 60, 220);
  const code = box(0, 120);
  const join = box(120, 120);
  const all = [name, wardrobe, create, code, join];

  it('vai para o vizinho de cada lado', () => {
    expect(nearest(name, all, 1, 0)).toBe(1);
    expect(nearest(name, all, 0, 1)).toBe(2);
    expect(nearest(create, all, 0, -1)).toBe(0);
    expect(nearest(join, all, 0, -1)).toBe(2);
    expect(nearest(join, all, -1, 0)).toBe(3);
  });

  it('fica onde está quando não há nada naquela direção', () => {
    expect(nearest(name, all, -1, 0)).toBe(-1);
    expect(nearest(join, all, 0, 1)).toBe(-1);
    expect(nearest(join, all, 1, 0)).toBe(-1);
  });

  it('prefere a mesma coluna a um item mais perto fora dela', () => {
    expect(nearest(box(0, 0), [box(300, 50), box(0, 140)], 0, 1)).toBe(1);
  });
});
