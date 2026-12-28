import { SIM_HZ } from './about';
import { Rules } from './module';

export interface RoomSetup {
  /** Quem criou a sala. */
  host?: string;
  seed: string;
}

/** A sala, calculada nesta página do mesmo jeito que no servidor do Veyvox. */
export class RulesRoom {
  private readonly rules: Rules;
  private ticks = 0;
  private started: number | null = null;

  /** `send` recebe uma vista da memória do módulo: quem precisa dos bytes depois copia. */
  constructor(setup: RoomSetup, send: (seat: number, reliable: boolean, bytes: Uint8Array) => void) {
    this.rules = new Rules(send);
    this.rules.go.start(...this.rules.writeText(JSON.stringify(setup)));
  }

  enter(seat: number, account: string): void {
    this.rules.go.enter(seat, ...this.rules.writeText(account));
  }

  leave(seat: number): void {
    this.rules.go.leave(seat);
  }

  message(seat: number, reliable: boolean, bytes: Uint8Array): void {
    this.rules.go.message(seat, reliable ? 1 : 0, this.rules.write(bytes), bytes.length);
  }

  /** Dá os passos que faltam até `now`, em segundos. Depois de uma pausa longa não tenta recuperar tudo. */
  run(now: number): void {
    this.started ??= now;
    const due = Math.floor((now - this.started) * SIM_HZ);
    if (due - this.ticks > SIM_HZ / 2) this.ticks = due - SIM_HZ / 2;
    for (; this.ticks < due; this.ticks++) this.rules.go.tick();
  }
}
