import { NetError, type Link, type Network } from './link';

interface Options {
  /** Atraso de ida, em segundos, e variação aleatória somada a ele. */
  delay: number;
  jitter: number;
  /** Fração dos pacotes rápidos que some. */
  loss: number;
}

class FakeLink implements Link {
  onMessage: (message: unknown) => void = () => {};
  onFast: (text: unknown) => void = () => {};
  onClose: () => void = () => {};
  peer!: FakeLink;
  open = true;
  private lastArrival = 0;

  constructor(private readonly net: FakeNetwork) {}

  send(message: unknown): void {
    if (!this.open) return;
    const text = JSON.stringify(message);
    // Garantido e em ordem: nunca chega antes do anterior.
    this.lastArrival = Math.max(this.lastArrival, this.net.arrival());
    this.net.at(this.lastArrival, () => this.peer.open && this.peer.onMessage(JSON.parse(text)));
  }
  sendFast(text: string): void {
    this.net.fastBytes = Math.max(this.net.fastBytes, text.length);
    if (!this.open || this.net.random() < this.net.options.loss) return;
    this.net.at(this.net.arrival(), () => this.peer.open && this.peer.onFast(text));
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
