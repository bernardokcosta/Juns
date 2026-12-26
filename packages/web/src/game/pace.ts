/** Acima disto um quadro a mais já não se vê, e a placa de vídeo faz falta para a voz e os vídeos da chamada. */
const MOST = 170;
/** No menu e na sala, a partida do fundo não precisa de mais. */
const MOST_BEHIND = 75;
/** Quanto a tela pode passar do teto sem perder metade dos quadros: 165 Hz medido com tremor não vira 82. */
const SPARE = 0.2;
/** Quadros da tela que dizem de quantos em quantos ela pisca. */
const SAMPLE = 60;
/** Vale a mais rápida das últimas medidas: com a placa no limite, a tela também chama o jogo mais devagar. */
const MEMORY = 20;

/**
 * Escolhe em quais quadros da tela desenhar. Sempre um a cada tantos, contados pela tela: um teto que não
 * divide a taxa do monitor faria o movimento tremer.
 */
export class FramePace {
  /** Segundos entre dois quadros da tela. */
  period = 1 / 60;
  private readonly steps: number[] = [];
  private readonly periods: number[] = [];
  private before = 0;
  private drawn = 0;

  /** Um quadro da tela, com o horário dele em milissegundos. Devolve se é para desenhar. */
  due(now: number, behind: boolean, aiming: boolean): boolean {
    const step = now - this.before;
    this.before = now;
    if (step > 1 && step < 60) this.steps.push(step);
    if (this.steps.length >= SAMPLE) {
      // Quadro perdido só alonga a espera: a taxa de verdade está entre as mais curtas.
      this.periods.push(this.steps.sort((a, b) => a - b)[Math.floor(SAMPLE / 5)]! / 1000);
      if (this.periods.length > MEMORY) this.periods.shift();
      this.period = Math.min(...this.periods);
      this.steps.length = 0;
    }
    if (now - this.drawn < (this.every(behind, aiming) - 0.5) * this.period * 1000) return false;
    this.drawn = now;
    return true;
  }

  /** Descarta a medida em curso. Com a cena em montagem os quadros vêm aos trancos, e a tela pareceria mais rápida do que é. */
  forget(): void {
    this.steps.length = 0;
  }

  /** De quantos em quantos quadros da tela se desenha. Com a mira na mão, todos: ali cada milissegundo se sente. */
  every(behind: boolean, aiming: boolean): number {
    if (aiming) return 1;
    return Math.max(1, Math.ceil(1 / this.period / (behind ? MOST_BEHIND : MOST) - SPARE));
  }
}
