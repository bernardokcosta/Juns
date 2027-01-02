import type { Door, Link } from './link';
import { NetError, pageClock } from './link';
import { hostPeers, joinPeer } from './peer';
import { newCode } from './protocol';
import { Table } from './table';

/** Se o código sorteado já estiver em uso, tenta outros. */
const CODE_TRIES = 5;

/** Entrar com um código na sala que está no navegador de outra pessoa. */
export function guestDoor(code: string): Door {
  return { ...pageClock, code, patience: 25, open: () => joinPeer(code), update: () => {}, close: () => {} };
}

/** Uma sala nova neste navegador, com um código para convidar os outros. */
export class TableDoor implements Door {
  code = '';
  readonly patience = 0;
  readonly now = pageClock.now;
  readonly lead = pageClock.lead;
  private readonly table = new Table(crypto.randomUUID());
  private peers: { close(): void } | null = null;
  private closed = false;

  async open(): Promise<Link> {
    for (let attempt = 1; !this.peers; attempt++) {
      const code = newCode();
      try {
        this.peers = await hostPeers(code, (link) => this.table.accept(link));
        this.code = code;
      } catch (error) {
        if (!(error instanceof NetError) || error.reason !== 'code-taken' || attempt >= CODE_TRIES) throw error;
      }
    }
    if (this.closed) this.peers.close();
    return this.table.sit();
  }

  update(now: number): void {
    this.table.run(now);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.table.close();
    // As despedidas ainda precisam sair.
    setTimeout(() => this.peers?.close(), 500);
  }
}
