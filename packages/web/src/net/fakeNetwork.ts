import type { Bytes } from './bytes';
import { NetError, type Link, type Network } from './link';

interface Options {
  /** Atraso de ida, em segundos, e variação aleatória somada a ele. */
  delay: number;
  jitter: number;
  /** Fração dos pacotes rápidos que some. */
  loss: number;
  /** Bytes por segundo em cada sentido. Sem isto, a rede não tem limite. */
  bandwidth?: number;
  /** Como quando a chamada não consegue ligar as pessoas direto. */
  relayed?: boolean;
}

/** Segundos até o canal garantido perceber uma perda e reenviar. */
const RESEND = 0.25;

class FakeLink implements Link {
  onMessage: (message: unknown) => void = () => {};
  onFast: (text: unknown) => void = () => {};
  onClose: () => void = () => {};
  peer!: FakeLink;
  open = true;
  private lastArrival = 0;
  /** Quando o último byte já aceito termina de sair. */
  private busyUntil = 0;

  constructor(private readonly net: FakeNetwork) {}

  get direct(): boolean {
    return !this.net.options.relayed;
  }

  /** Ocupa a rede com este tanto de bytes e devolve a espera até tudo sair. */
  private occupy(bytes: number): number {
    const { bandwidth } = this.net.options;
    if (!bandwidth) return 0;
    this.busyUntil = Math.max(this.busyUntil, this.net.now) + bytes / bandwidth;
    return this.busyUntil - this.net.now;
  }

  send(message: unknown): void {
    if (!this.open) return;
    const text = JSON.stringify(message);
    const wait = this.occupy(text.length);
    // O que se perde é mandado de novo, e isso demora: medido no navegador, de 200 a 400 ms.
    let again = 0;
    while (this.net.random() < this.net.options.loss) again += RESEND;
    // Garantido e em ordem: nunca chega antes do anterior, que segura todos os de trás.
    this.lastArrival = Math.max(this.lastArrival, this.net.arrival() + wait + again);
    this.net.at(this.lastArrival, () => this.peer.open && this.peer.onMessage(JSON.parse(text)));
  }
  sendFast(bytes: Bytes): boolean {
    const { bandwidth = Infinity, loss } = this.net.options;
    this.net.fastBytes = Math.max(this.net.fastBytes, bytes.length);
    // O mesmo limite de fila do WebRTC.
    if (!this.open || (this.busyUntil - this.net.now) * bandwidth > 600) return false;
    this.net.totalFast += bytes.length;
    const wait = this.occupy(bytes.length);
    if (this.net.random() < loss) return true;
    this.net.at(this.net.arrival() + wait, () => this.peer.open && this.peer.onFast(bytes));
    return true;
  }
  close(): void {
    if (!this.open) return;
    this.open = false;
    this.net.at(this.net.arrival(), () => {
      if (!this.peer.open) return;
      this.peer.open = false;
      this.peer.onClose();
    });
  }
}

/** Rede de mentira para os testes, com relógio próprio e sorteio repetível. */
export class FakeNetwork implements Network {
  now = 0;
  fastBytes = 0;
  totalFast = 0;
  readonly links: FakeLink[] = [];
  private readonly rooms = new Map<string, (link: Link) => void>();
  private queue: { time: number; order: number; run: () => void }[] = [];
  private order = 0;
  private seed = 1;

  constructor(readonly options: Options) {}

  random(): number {
    this.seed = (this.seed * 16807) % 2147483647;
    return this.seed / 2147483647;
  }
  arrival(): number {
    return this.now + this.options.delay + this.random() * this.options.jitter;
  }
  at(time: number, run: () => void): void {
    this.queue.push({ time, order: this.order++, run });
  }
  advance(dt: number): void {
    this.now += dt;
    const due = this.queue.filter((q) => q.time <= this.now).sort((a, b) => a.time - b.time || a.order - b.order);
    this.queue = this.queue.filter((q) => q.time > this.now);
    for (const q of due) q.run();
  }

  async host(code: string, onLink: (link: Link) => void): Promise<{ close(): void }> {
    if (this.rooms.has(code)) throw new NetError('code-taken');
    this.rooms.set(code, onLink);
    return { close: () => void this.rooms.delete(code) };
  }
  async join(code: string): Promise<Link> {
    const accept = this.rooms.get(code);
    if (!accept) throw new NetError('no-room');
    const a = new FakeLink(this);
    const b = new FakeLink(this);
    a.peer = b;
    b.peer = a;
    this.links.push(a);
    accept(b);
    return a;
  }

  /** Derruba uma conexão sem avisar ninguém, como um cabo puxado. */
  cut(link: FakeLink): void {
    link.open = false;
    link.peer.open = false;
  }
}

/** O relógio de verdade, guardado antes de os testes trocarem os relógios. */
const breathe = setTimeout;
let settled = 0;

/** Espera as promessas em aberto. De vez em quando cede a vez: preso num teste longo, o Vitest o daria por travado. */
export async function settle(): Promise<void> {
  for (let i = 0; i < 8; i++) await Promise.resolve();
  if (++settled % 600 === 0) await new Promise<void>((done) => void breathe(done, 0));
}
