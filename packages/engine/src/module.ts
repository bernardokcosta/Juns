import base64 from '../dist/rules.js';

/** As portas do módulo em Rust, `rules/abi.rs`. Endereços e tamanhos em bytes. */
export interface Exports {
  memory: WebAssembly.Memory;
  allocate(length: number): number;
  start(address: number, length: number): void;
  enter(seat: number, address: number, length: number): void;
  leave(seat: number): void;
  message(seat: number, reliable: number, address: number, length: number): void;
  tick(): void;
  page_text(): number;
  page_shown(): number;
  page_about(): number;
  page_local(length: number): number;
  page_net(round: number, game: number, players: number, you: number, hold: number, lead: number): void;
  page_names(): number;
  page_due(now: number): number;
  page_step(now: number, x: number, z: number, aim: number, tilt: number, buttons: number): void;
  page_tell(): number;
  page_receive(length: number, now: number): number;
  page_draw(now: number): number;
  page_party(): number;
  page_next_round(): void;
  page_hold(seconds: number): void;
  page_stats(): number;
  page_trace(yaw: number, pitch: number): void;
  page_height(player: number): number;
  page_item(seed: number, k: number): number;
  page_item_z(travel: number, k: number): number;
  page_surge(t: number): number;
  page_belt_speed(t: number): number;
  page_lane(index: number, count: number): number;
  page_crosses(ax: number, az: number, bx: number, bz: number, x: number, z: number, halfX: number, halfZ: number, margin: number): number;
}

/** O módulo vem comprimido dentro do script: ver `scripts/build.mjs`. */
async function unpacked(): Promise<ArrayBuffer> {
  const packed = new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))]);
  return new Response(packed.stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer();
}

const module = await WebAssembly.compile(await unpacked());

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** Uma instância do módulo, com a memória dela. */
export class Rules {
  readonly go: Exports;
  private bytes = new Uint8Array();
  private numbers = new Float64Array();

  constructor(send: (seat: number, reliable: boolean, bytes: Uint8Array) => void = () => {}) {
    const text = (address: number, length: number) => decoder.decode(this.view(address, length));
    const veyvox = {
      send: (seat: number, reliable: number, address: number, length: number) => send(seat, reliable !== 0, this.view(address, length)),
      say: () => {},
      log: (address: number, length: number) => console.error(text(address, length)),
    };
    this.go = new WebAssembly.Instance(module, { veyvox }).exports as unknown as Exports;
  }

  /** Um pedaço da memória do módulo. Só vale até a próxima chamada. */
  view(address: number, length: number): Uint8Array {
    // Quando a memória cresce, a vista antiga fica vazia.
    if (this.bytes.buffer !== this.go.memory.buffer) this.bytes = new Uint8Array(this.go.memory.buffer);
    return this.bytes.subarray(address, address + length);
  }

  /** Copia para onde a próxima chamada vai ler, e devolve o endereço. */
  write(bytes: Uint8Array): number {
    const address = this.go.allocate(bytes.length);
    this.view(address, bytes.length).set(bytes);
    return address;
  }

  writeText(text: string): [address: number, length: number] {
    const bytes = encoder.encode(text);
    return [this.write(bytes), bytes.length];
  }

  readJson<T>(length: number): T {
    return JSON.parse(decoder.decode(this.view(this.go.page_text(), length))) as T;
  }

  /** Os números que o módulo acabou de mostrar, do primeiro em `offset`. */
  shown(): { numbers: Float64Array; offset: number } {
    if (this.numbers.buffer !== this.go.memory.buffer) this.numbers = new Float64Array(this.go.memory.buffer);
    this.place.numbers = this.numbers;
    this.place.offset = this.go.page_shown() / 8;
    return this.place;
  }
  private readonly place = { numbers: this.numbers, offset: 0 };
}

/** Para as perguntas que não dependem de nenhuma partida. */
export const tools = new Rules();
