/** Aparência de uma pessoa: uma lista curta de números, que cabe no aperto de mão da sala. */

/** Cores de roupa e equipamento. Nada vivo demais: tudo já viu dias melhores. */
export const COLORS = [
  0x1e1d1c, 0x4a4844, 0x86827a, 0xa39c8c, 0x7c1f16, 0xb5402a, 0xc06a24, 0xb98a2c, 0x8a7a3a, 0x55602f, 0x2f4a34, 0x2f5a57,
  0x2c4a6b, 0x232f4a, 0x4b2f55, 0x7a3a4c, 0x5a3b26, 0x9a7650,
] as const;
export const TONES = [0xc99a7c, 0xb58468, 0x9a6c50, 0x7c5540, 0x5c3d2d, 0x3f2a20, 0xa9a596, 0x7d8a72] as const;

/** Quantas opções cada parte tem, na ordem em que viaja pela rede. */
export const PARTS = {
  build: 3,
  tone: TONES.length,
  outfit: 9,
  main: COLORS.length,
  trim: COLORS.length,
  gloves: 4,
  gloveColor: COLORS.length,
  bootColor: COLORS.length,
  hat: 12,
  hatColor: COLORS.length,
  mask: 12,
  maskColor: COLORS.length,
  extra: 7,
  print: 8,
} as const;
export type LookPart = keyof typeof PARTS;
export type Look = Record<LookPart, number>;
export const LOOK_PARTS = Object.keys(PARTS) as LookPart[];

export const packLook = (look: Look): number[] => LOOK_PARTS.map((part) => look[part]);

/** Aceita o que vier de outra pessoa ou do navegador: o que não servir vira nulo. */
export function readLook(data: unknown): Look | null {
  if (!Array.isArray(data) || data.length !== LOOK_PARTS.length) return null;
  const look = {} as Look;
  for (const [i, part] of LOOK_PARTS.entries()) {
    const v: unknown = data[i];
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v >= PARTS[part]) return null;
    look[part] = v;
  }
  return look;
}

const base: Look = { build: 1, tone: 1, outfit: 0, main: 5, trim: 1, gloves: 1, gloveColor: 16, bootColor: 0, hat: 0, hatColor: 7, mask: 1, maskColor: 0, extra: 0, print: 0 };

/** Combinações prontas: a cara dos bots e o ponto de partida de quem chega. */
const PRESETS: readonly Partial<Look>[] = [
  { outfit: 0, main: 5, trim: 1, mask: 5, maskColor: 1, gloves: 1, extra: 2 },
  { outfit: 5, main: 12, trim: 13, mask: 4, maskColor: 17, gloves: 0, tone: 3 },
  { outfit: 0, main: 7, trim: 16, hat: 1, hatColor: 7, mask: 9, maskColor: 2, gloves: 1, extra: 1 },
  { outfit: 2, main: 10, trim: 3, mask: 7, maskColor: 17, gloves: 2, gloveColor: 4, build: 2 },
  { outfit: 4, main: 14, trim: 0, mask: 2, maskColor: 0, gloves: 2, gloveColor: 0 },
  { outfit: 1, main: 3, trim: 11, hat: 6, hatColor: 16, gloves: 0, extra: 5, tone: 2 },
  { outfit: 7, main: 0, trim: 4, hat: 8, hatColor: 0, mask: 6, maskColor: 3, gloves: 1, gloveColor: 0 },
  { outfit: 6, main: 3, trim: 9, hat: 11, hatColor: 4, mask: 3, maskColor: 3, gloves: 3, extra: 4 },
  { outfit: 3, main: 9, trim: 0, hat: 2, hatColor: 9, mask: 1, extra: 1, gloves: 1, gloveColor: 0 },
  { outfit: 8, main: 0, trim: 12, hat: 3, hatColor: 1, mask: 11, maskColor: 3, gloves: 3, gloveColor: 0 },
];

/** Cor da roupa que mais se parece com a do lugar na mesa. */
export const presetLook = (index: number): Look => ({ ...base, ...PRESETS[index % PRESETS.length] });

const NEUTRAL = [0, 1, 2, 3, 16, 17] as const;
const BOOTS = [0, 0, 1, 16] as const;

export function randomLook(random: () => number = Math.random): Look {
  const pick = (n: number) => Math.floor(random() * n);
  const look = { ...base };
  for (const part of LOOK_PARTS) look[part] = pick(PARTS[part]);
  // Uma cor manda; o resto é neutro ou repete essa cor, senão vira fantasia de palhaço.
  const neutral = () => NEUTRAL[pick(NEUTRAL.length)]!;
  look.trim = random() < 0.8 ? neutral() : look.trim;
  look.gloveColor = random() < 0.75 ? neutral() : look.main;
  look.bootColor = BOOTS[pick(BOOTS.length)]!;
  look.hatColor = random() < 0.6 ? neutral() : look.main;
  look.maskColor = random() < 0.7 ? neutral() : look.trim;
  // Rosto coberto na maioria das vezes, e só de vez em quando pele de morto.
  if (look.mask === 0 && random() < 0.6) look.mask = 1 + pick(PARTS.mask - 1);
  if (look.tone > 5 && random() < 0.6) look.tone = pick(6);
  // Balde e máscara inteira juntos não aparecem.
  if (look.hat === 6) look.mask = 0;
  return look;
}
