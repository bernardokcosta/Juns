import { IDLE_INPUT, type PlayerInput } from '@juns/engine';

/** Quantos passos repetir a última entrada antes de soltar os controles de quem sumiu. */
const REPEAT_LIMIT = 15;
/** Janela, em passos, para perceber que a fila está mais funda do que precisa. */
const TRIM_WINDOW = 45;
/** Sobra que só um engasgo explica: não espera a janela inteira para sumir. */
const FLOOD = 6;
const FLOOD_WINDOW = 12;
/** Folga que fica para a próxima rajada. */
const SLACK = 1;
const MAX_WAITING = 30;

/**
 * Fila de entradas de um convidado. O anfitrião tira uma por passo; a rede entrega em
 * rajadas. A folga cresce sozinha quando a rede treme e encolhe quando ela melhora.
 */
export class InputQueue {
  /** Última entrada já usada. */
  ack = 0;
  private waiting: { seq: number; input: PlayerInput }[] = [];
  private newest = 0;
  private last: PlayerInput = IDLE_INPUT;
  private missed = 0;
  private lowest = Infinity;
  private steps = 0;
  /** Entradas a mais que ainda serão gastas, uma por passo, para o atraso sumir sem um salto. */
  private surplus = 0;

  push(first: number, inputs: readonly PlayerInput[]): void {
    inputs.forEach((input, i) => {
      const seq = first + i;
      if (seq <= this.newest) return;
      this.newest = seq;
      this.waiting.push({ seq, input });
    });
    while (this.waiting.length > MAX_WAITING) this.merge();
  }

  /** Junta as duas mais antigas sem perder um toque de botão. */
  private merge(): void {
    if (this.waiting.length < 2) return;
    const a = this.waiting.shift()!;
    const b = this.waiting[0]!;
    if (a.input.action && !b.input.action) b.input = { ...b.input, action: true, aim: a.input.aim };
    if (a.input.push && !b.input.push) b.input = { ...b.input, push: true };
  }

  take(): PlayerInput {
    this.lowest = Math.min(this.lowest, this.waiting.length);
    this.steps++;
    if (this.steps >= TRIM_WINDOW || (this.steps >= FLOOD_WINDOW && this.lowest > FLOOD)) {
      // O que ficou parado a janela inteira é atraso à toa.
      this.surplus = Math.max(0, this.lowest - SLACK);
      this.steps = 0;
      this.lowest = Infinity;
    }
    if (this.surplus > 0) {
      this.surplus--;
      this.merge();
    }
    const next = this.waiting.shift();
    if (next) {
      this.ack = next.seq;
      this.last = next.input;
      this.missed = 0;
      return next.input;
    }
    if (++this.missed > REPEAT_LIMIT) this.last = IDLE_INPUT;
    return { ...this.last, action: false, push: false };
  }
}
