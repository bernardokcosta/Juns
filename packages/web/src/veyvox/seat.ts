import type { GameResult } from '../net/host';
import type { RoomPhase } from '../net/protocol';
import { ApiError, type Bridge } from './bridge';
import type { CallNetwork } from './callNetwork';

const READ_EVERY = 3000;
const PHASES = { lobby: 'lobby', play: 'playing', round: 'playing', final: 'finished' } as const;

/**
 * O lugar desta pessoa na sala do Veyvox. Lê a sala no servidor a cada poucos segundos, o que
 * também conta como presença, e avisa quando o anfitrião muda.
 */
export class CallSeat {
  private phase = '';
  private reading = false;
  private again = false;
  private left = false;
  private readonly timer: ReturnType<typeof setInterval>;

  constructor(
    private readonly bridge: Bridge,
    private readonly network: CallNetwork,
    /** `first`: a primeira resposta, não uma troca. */
    private readonly onHost: (you: boolean, first: boolean) => void,
    private readonly onGone: () => void,
  ) {
    this.timer = setInterval(() => void this.read(), READ_EVERY);
    bridge.on('ws_invalidated', () => void this.read());
    void this.read();
  }

  async read(): Promise<void> {
    if (this.left) return;
    if (this.reading) {
      this.again = true;
      return;
    }
    this.reading = true;
    try {
      const { hostMissing, hostId } = this.network;
      this.apply(await this.bridge.readRoom(hostMissing && hostId ? { missing: hostId } : {}));
    } catch (error) {
      // Queda de rede ou da voz se resolve sozinha; sala que não existe mais, não.
      if (error instanceof ApiError && error.code === 'game_room_not_found') this.gone();
    }
    this.reading = false;
    if (this.again) {
      this.again = false;
      void this.read();
    }
  }

  private gone(): void {
    if (this.left) return;
    this.stop();
    this.onGone();
  }

  private apply(state: unknown): void {
    const hostId = (state as { hostId?: unknown } | null)?.hostId;
    if (this.left || typeof hostId !== 'string' || hostId === this.network.hostId) return;
    const first = this.network.hostId === '';
    this.network.hostId = hostId;
    this.phase = '';
    this.onHost(hostId === this.network.me.id, first);
  }

  /** Conta ao servidor em que pé está a partida, para o cartão da sala na chamada. */
  tellPhase(phase: RoomPhase): void {
    if (this.left || PHASES[phase] === this.phase) return;
    this.phase = PHASES[phase];
    void this.bridge.command({ type: 'phase', phase: this.phase }).catch(() => (this.phase = ''));
  }

  /** Um minijogo fechou: o servidor paga o XP a quem tem conta. */
  async tellResult({ key, count, places }: GameResult): Promise<void> {
    const results = places.map(([userId, place]) => ({ userId, place }));
    if (results.length < 2) return;
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        await this.bridge.command({ type: 'result', key, count, results });
        return;
      } catch (error) {
        if (error instanceof ApiError && error.code === 'invalid_body') return;
        await new Promise((resolve) => setTimeout(resolve, 2000 * (attempt + 1)));
      }
    }
  }

  private stop(): void {
    this.left = true;
    clearInterval(this.timer);
  }

  /** Avisa o servidor antes de o Veyvox fechar o jogo, para a sala passar adiante na hora. */
  leave(): void {
    if (this.left) return;
    this.stop();
    const close = () => this.bridge.post('leave_room');
    void Promise.race([this.bridge.command({ type: 'leave' }).catch(() => {}), new Promise((resolve) => setTimeout(resolve, 800))]).then(close);
  }
}
