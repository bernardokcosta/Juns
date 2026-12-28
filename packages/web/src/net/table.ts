import { MAX_PLAYERS, RulesRoom } from '@juns/engine';
import type { Link } from './link';

/** Quem se conecta e não se apresenta a tempo sai. */
const HELLO_LIMIT = 8;
/** Mais gente batendo à porta do que cabe na sala: o módulo diz aos que sobram que está cheia. */
const SEATS = MAX_PLAYERS + 6;

interface Guest {
  link: Link;
  seat: number;
  /** Já se apresentou. */
  known: boolean;
  since: number;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** Uma sala nesta página, para quem joga fora do Veyvox: o mesmo módulo do servidor, com as conexões ligadas nele. */
export class Table {
  private readonly rules: RulesRoom;
  private readonly guests = new Map<number, Guest>();
  /** O módulo fala no meio de uma chamada, e não pode ser chamado de volta antes de ela acabar. */
  private readonly told: [seat: number, message: unknown, bytes: Uint8Array | null][] = [];
  private telling = false;
  private now = 0;

  constructor(seed: string) {
    this.rules = new RulesRoom({ seed }, (seat, reliable, bytes) => {
      this.told.push(reliable ? [seat, JSON.parse(decoder.decode(bytes)), null] : [seat, null, bytes.slice()]);
    });
  }

  private flush(): void {
    if (this.telling) return;
    this.telling = true;
    for (let next = this.told.shift(); next; next = this.told.shift()) {
      const [seat, message, bytes] = next;
      const link = this.guests.get(seat)?.link;
      if (bytes) link?.sendFast(bytes);
      else link?.send(message as object);
    }
    this.telling = false;
  }

  /** Recebe alguém. Quem já esteve aqui volta ao próprio lugar pelo código da aba. */
  accept(link: Link): void {
    let seat = 0;
    while (this.guests.has(seat)) seat++;
    if (seat >= SEATS) {
      link.close();
      return;
    }
    const guest: Guest = { link, seat, known: false, since: this.now };
    this.guests.set(seat, guest);
    link.onMessage = (raw) => {
      const message = raw as { type?: unknown; token?: unknown } | null;
      if (!guest.known) {
        if (message?.type !== 'hello' || typeof message.token !== 'string' || message.token.length < 8 || message.token.length > 64) return;
        guest.known = true;
        this.rules.enter(seat, message.token);
      }
      this.rules.message(seat, true, encoder.encode(JSON.stringify(message)));
      this.flush();
    };
    link.onFast = (bytes) => {
      if (guest.known) this.rules.message(seat, false, bytes);
    };
    link.onClose = () => this.drop(guest);
  }

  private drop(guest: Guest): void {
    if (this.guests.get(guest.seat) !== guest) return;
    this.guests.delete(guest.seat);
    if (guest.known) this.rules.leave(guest.seat);
    this.flush();
  }

  /** Um lugar para esta própria página. */
  sit(): Link {
    const [here, there] = pair();
    this.accept(there);
    return here;
  }

  run(now: number): void {
    this.now = now;
    for (const guest of [...this.guests.values()]) {
      if (guest.known || now - guest.since < HELLO_LIMIT) continue;
      guest.link.close();
      this.drop(guest);
    }
    this.rules.run(now);
    this.flush();
  }

  close(): void {
    for (const { link } of this.guests.values()) {
      link.send({ type: 'bye' });
      setTimeout(() => link.close(), 300);
    }
    this.guests.clear();
  }
}

/** Duas pontas ligadas uma na outra, sem rede no meio. */
export function pair(): [Link, Link] {
  let open = true;
  const make = (): Link => ({ send: () => {}, sendFast: () => {}, onMessage: () => {}, onFast: () => {}, onClose: () => {}, close: () => {} });
  const ends: [Link, Link] = [make(), make()];
  ends.forEach((end, i) => {
    const other = ends[1 - i]!;
    end.send = (message) => {
      if (open) other.onMessage(message);
    };
    end.sendFast = (bytes) => {
      if (open) other.onFast(bytes);
    };
    end.close = () => {
      if (!open) return;
      open = false;
      other.onClose();
    };
  });
  return ends;
}
