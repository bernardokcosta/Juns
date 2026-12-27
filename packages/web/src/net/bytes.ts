/**
 * Listas de números em poucos bytes, para o canal rápido. Em texto, um retrato da partida tem mais que o dobro do
 * tamanho, e é o tamanho que faz a rede engasgar quando perde pacotes.
 *
 * O primeiro byte diz o que vem: 0 a 127 é o próprio número; daí em diante, uma das marcas abaixo.
 */
const NULL = 0x80;
const TRUE = 0x81;
const FALSE = 0x82;
const TEXT = 0x83;
const LONG_LIST = 0x84;
const OBJECT = 0x85;
/** Número qualquer, com os 8 bytes dele. */
const FLOAT = 0x86;
/** Número com cinco casas. */
const FINE = 0x87;
/** Lista de 0 a 23 itens, com o tamanho na própria marca. */
const LIST = 0x88;
const SHORT = 24;
/** Inteiro: 4 bits na marca, o resto depois. */
const INT = 0xa0;
/** Número com três casas: 5 bits na marca, o resto depois. */
const MILLI = 0xc0;

/** Acima disto a conta de bits deixa de ser exata, e o número vai inteiro. */
const MOST = 2 ** 51;
const MAX_TEXT = 64;
const MAX_DEPTH = 8;

export type Bytes = Uint8Array<ArrayBuffer>;

class Writer {
  private buffer = new Uint8Array(2048);
  private view = new DataView(this.buffer.buffer);
  length = 0;

  private room(bytes: number): void {
    if (this.length + bytes <= this.buffer.length) return;
    const bigger = new Uint8Array(2 * (this.length + bytes));
    bigger.set(this.buffer);
    this.buffer = bigger;
    this.view = new DataView(bigger.buffer);
  }
  private byte(value: number): void {
    this.room(1);
    this.buffer[this.length++] = value;
  }
  private rest(value: number): void {
    let left = value;
    while (left >= 128) {
      this.byte(128 | (left % 128));
      left = Math.floor(left / 128);
    }
    this.byte(left);
  }
  /** `bits` do número vão na marca; um bit a mais diz se há continuação. O sinal fica no bit mais baixo. */
  private signed(mark: number, bits: number, value: number): void {
    const folded = value < 0 ? -2 * value - 1 : 2 * value;
    const inside = 2 ** bits;
    if (folded < inside) return this.byte(mark | folded);
    this.byte(mark | inside | folded % inside);
    this.rest(Math.floor(folded / inside));
  }
  private number(n: number): void {
    if (Number.isInteger(n) && Math.abs(n) < MOST) {
      if (n >= 0 && n < 128) this.byte(n);
      else this.signed(INT, 4, n);
      return;
    }
    const milli = Math.round(n * 1000);
    if (milli / 1000 === n && Math.abs(milli) < MOST) return this.signed(MILLI, 5, milli);
    const fine = Math.round(n * 100_000);
    if (fine / 100_000 === n && Math.abs(fine) < MOST) {
      this.byte(FINE);
      this.rest(fine < 0 ? -2 * fine - 1 : 2 * fine);
      return;
    }
    this.byte(FLOAT);
    this.room(8);
    this.view.setFloat64(this.length, n);
    this.length += 8;
  }
  private text(value: string): void {
    const bytes = new TextEncoder().encode(value);
    this.rest(bytes.length);
    this.room(bytes.length);
    this.buffer.set(bytes, this.length);
    this.length += bytes.length;
  }
  value(v: unknown): void {
    if (typeof v === 'number') this.number(v);
    else if (Array.isArray(v)) {
      if (v.length < SHORT) this.byte(LIST + v.length);
      else {
        this.byte(LONG_LIST);
        this.rest(v.length);
      }
      for (const item of v) this.value(item);
    } else if (v === true) this.byte(TRUE);
    else if (v === false) this.byte(FALSE);
    else if (typeof v === 'string') {
      this.byte(TEXT);
      this.text(v);
    } else if (typeof v === 'object' && v !== null) {
      const fields = Object.entries(v).filter(([, field]) => field !== undefined);
      this.byte(OBJECT);
      this.rest(fields.length);
      for (const [key, field] of fields) {
        this.text(key);
        this.value(field);
      }
    } else this.byte(NULL);
  }
  done(): Bytes {
    return this.buffer.slice(0, this.length);
  }
}

class Reader {
  private at = 0;
  private readonly view: DataView;

  constructor(private readonly bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }
  get ended(): boolean {
    return this.at >= this.bytes.length;
  }
  private byte(): number {
    if (this.ended) throw new Error('pacote cortado');
    return this.bytes[this.at++]!;
  }
  private rest(): number {
    let value = 0;
    let scale = 1;
    for (let i = 0; i < 8; i++) {
      const b = this.byte();
      value += (b & 127) * scale;
      if (b < 128) return value;
      scale *= 128;
    }
    throw new Error('número grande demais');
  }
  /** Quantos itens vêm. Cada um ocupa ao menos um byte: um número maior que o pacote é mentira. */
  private count(): number {
    const n = this.rest();
    if (n > this.bytes.length - this.at) throw new Error('lista maior que o pacote');
    return n;
  }
  private signed(mark: number, bits: number): number {
    const inside = 2 ** bits;
    const low = mark & (inside - 1);
    return unfold(mark & inside ? low + this.rest() * inside : low);
  }
  private text(): string {
    const n = this.count();
    if (n > MAX_TEXT) throw new Error('texto longo demais');
    this.at += n;
    return new TextDecoder().decode(this.bytes.subarray(this.at - n, this.at));
  }
  private list(length: number, depth: number): unknown[] {
    const out: unknown[] = [];
    for (let i = 0; i < length; i++) out.push(this.value(depth + 1));
    return out;
  }
  value(depth = 0): unknown {
    if (depth > MAX_DEPTH) throw new Error('listas demais');
    const mark = this.byte();
    if (mark < 128) return mark;
    if (mark >= MILLI) return this.signed(mark, 5) / 1000;
    if (mark >= INT) return this.signed(mark, 4);
    if (mark >= LIST) return this.list(mark - LIST, depth);
    switch (mark) {
      case TRUE:
        return true;
      case FALSE:
        return false;
      case TEXT:
        return this.text();
      case LONG_LIST:
        return this.list(this.count(), depth);
      case OBJECT:
        return Object.fromEntries(Array.from({ length: this.count() }, () => [this.text(), this.value(depth + 1)]));
      case FLOAT: {
        this.at += 8;
        if (this.at > this.bytes.length) throw new Error('pacote cortado');
        return this.view.getFloat64(this.at - 8);
      }
      case FINE:
        return unfold(this.rest()) / 100_000;
      default:
        return null;
    }
  }
}

const unfold = (folded: number): number => (folded % 2 ? -(folded + 1) / 2 : folded / 2);

/** Um valor depois do outro, sem nada em volta: juntar dois pacotes junta o que eles dizem. */
export function encode(...values: unknown[]): Bytes {
  const writer = new Writer();
  for (const v of values) writer.value(v);
  return writer.done();
}

/** Tudo que há no pacote. Lança erro se ele estiver quebrado: os dados vêm de outra pessoa. */
export function decode(data: unknown): unknown[] {
  const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : data;
  if (!(bytes instanceof Uint8Array)) throw new Error('pacote de outro tipo');
  const reader = new Reader(bytes);
  const out: unknown[] = [];
  while (!reader.ended) out.push(reader.value());
  return out;
}

export function join(parts: readonly Uint8Array[]): Bytes {
  const all = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0));
  let at = 0;
  for (const p of parts) {
    all.set(p, at);
    at += p.length;
  }
  return all;
}
