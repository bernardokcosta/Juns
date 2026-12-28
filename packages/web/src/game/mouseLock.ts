/** Um movimento maior que isto, em pixels, só vale se os vizinhos dele mostram a mão correndo. */
const SUSPECT = 400;
/** De um movimento ao seguinte a mão não acelera mais do que isto. */
const SPEED_UP = 8;

/** Depois de um Escape o navegador recusa prender o mouse por pouco mais de um segundo: até lá, insiste calado. */
const INSIST_MS = 1600;
const RETRY_MS = 120;
/** Pedidos, já com toda a insistência, recusados em seguida antes de desistir de prender o mouse. */
const MOST_REFUSED = 2;
/** Espera entre dois pedidos feitos só porque o mouse andou. */
const ASK_EVERY = 600;

/**
 * Alguns navegadores soltam um salto falso, sozinho entre movimentos pequenos. Um giro rápido de verdade cresce e
 * diminui aos poucos: o movimento suspeito espera o seguinte, e se a mão continuou os dois valem.
 */
export class Jumps {
  private last = 0;
  private held: { x: number; y: number; size: number } | null = null;

  take(x: number, y: number, turn: (x: number, y: number) => void): void {
    const size = Math.max(Math.abs(x), Math.abs(y));
    if (size === 0) return;
    const { held } = this;
    this.held = null;
    if (held && size * SPEED_UP >= held.size && held.x * x + held.y * y > 0) turn(held.x, held.y);
    else if (size > SUSPECT && size > this.last * SPEED_UP) {
      this.held = { x, y, size };
      return;
    }
    this.last = size;
    turn(x, y);
  }

  clear(): void {
    this.held = null;
    this.last = 0;
  }
}

/** Prende o mouse na tela para a mira não ter borda, e conta cada movimento dele uma vez só. */
export class MouseLock {
  locked = false;
  /** Falta um clique no jogo para o mouse servir. */
  loose = false;
  /** `dropped`: o mouse estava preso e escapou agora. */
  onLoose: (loose: boolean, dropped: boolean) => void = () => {};
  /** Alguém está mirando com o mouse, e ele deveria estar preso. */
  wanted: () => boolean = () => false;
  /** Quanto o mouse preso andou. */
  onTurn: (dx: number, dy: number) => void = () => {};
  /** O navegador já deixou prender uma vez, ou já mostrou que nunca deixa. */
  private possible: boolean | null = null;
  /** Foi solto por Escape, tela cheia ou outra janela: só um clique no jogo prende de novo. */
  private letGo = false;
  private asking = false;
  private silent = false;
  private insistUntil = 0;
  private askAgainAt = 0;
  private refused = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** O movimento vem direto do aparelho, sem a aceleração do sistema: não há salto falso a procurar. */
  private direct = false;
  /** Este navegador conta cada movimento na hora, antes do `pointermove`, que junta os mesmos por quadro. */
  private early = false;
  /** O primeiro movimento depois de prender pode ser o cursor sendo levado ao meio. */
  private skip = false;
  private readonly jumps = new Jumps();

  constructor(private readonly surface: HTMLElement) {
    document.addEventListener('pointerlockchange', this.changed);
    document.addEventListener('pointerlockerror', this.failed);
  }

  /** Um clique ou tecla da pessoa pediu. */
  ask(clicked = false): void {
    if (this.locked || !this.wanted()) return;
    if (!clicked && (this.letGo || this.possible === false)) return;
    this.insistUntil = performance.now() + INSIST_MS;
    void this.request();
  }

  /** O mouse andou solto. O navegador só prende pouco depois de um clique ou tecla, e às vezes recusa a primeira vez. */
  askAgain(): void {
    if (navigator.userActivation?.isActive && performance.now() > this.askAgainAt) this.ask();
  }

  private async request(): Promise<void> {
    if (this.asking) return;
    clearTimeout(this.timer);
    this.asking = true;
    this.askAgainAt = performance.now() + ASK_EVERY;
    const ask = async (options?: { unadjustedMovement: boolean }) => {
      const answer: unknown = this.surface.requestPointerLock(options);
      // Navegador antigo não devolve promessa: quem responde são os eventos.
      this.silent = answer === undefined;
      await answer;
      return !this.silent;
    };
    try {
      // Sem a aceleração do sistema, a mesma distância na mesa gira sempre o mesmo tanto. Nem todo sistema tem.
      this.direct = await ask({ unadjustedMovement: true }).catch(async () => {
        await ask();
        return false;
      });
      this.asking = false;
    } catch {
      this.asking = false;
      this.refuse();
    }
  }

  private readonly failed = (): void => {
    if (this.silent) this.refuse();
  };

  private refuse(): void {
    if (this.locked || !this.wanted()) return;
    const active = navigator.userActivation?.isActive ?? true;
    if (active && this.possible !== null && performance.now() < this.insistUntil) {
      this.timer = setTimeout(() => {
        if (this.wanted() && !this.locked) void this.request();
      }, RETRY_MS);
    } else if (active && (this.possible === null || ++this.refused >= MOST_REFUSED)) {
      // Este lugar não deixa mesmo: os cliques voltam a atirar, e a borda da tela continua girando a mira.
      this.possible = this.letGo = false;
      this.setLoose(false);
      return;
    }
    this.setLoose(this.possible !== false);
  }

  setLoose(loose: boolean, dropped = false): void {
    if (loose === this.loose) return;
    this.loose = loose;
    this.onLoose(loose, dropped);
  }

  /** Um clique agora serve para prender o mouse, e não para atirar. */
  get takesClick(): boolean {
    return !this.locked && this.possible !== false;
  }

  release(): void {
    clearTimeout(this.timer);
    if (this.locked) document.exitPointerLock();
  }

  /** Uma vez nova de mirar: o que houve na anterior não conta. */
  renew(): void {
    clearTimeout(this.timer);
    this.letGo = false;
    this.refused = 0;
    this.setLoose(false);
  }

  private readonly changed = (): void => {
    const was = this.locked;
    this.locked = document.pointerLockElement === this.surface;
    if (was === this.locked) return;
    this.jumps.clear();
    this.early = false;
    if (this.locked) {
      this.skip = true;
      this.possible = true;
      this.letGo = false;
      this.refused = 0;
      // Só com o mouse preso: um mouse de jogo manda milhares destes por segundo.
      window.addEventListener('pointerrawupdate', this.moved);
      window.addEventListener('pointermove', this.moved);
      this.setLoose(false);
      // A vez acabou enquanto o navegador ainda prendia o mouse.
      if (!this.wanted()) this.release();
      return;
    }
    window.removeEventListener('pointerrawupdate', this.moved);
    window.removeEventListener('pointermove', this.moved);
    if (this.wanted()) {
      this.letGo = true;
      this.setLoose(true, true);
    }
  };

  private readonly moved = (raw: Event): void => {
    const e = raw as PointerEvent;
    if (e.pointerType !== 'mouse') return;
    const isEarly = e.type === 'pointerrawupdate';
    // Estes já foram contados um a um.
    if (this.early && !isEarly) return;
    // Uma página ocupada recebe muitos movimentos em um evento só: cada um vale.
    const list = e.getCoalescedEvents?.() ?? [];
    const steps = list.length > 0 ? list : [e];
    if (isEarly) {
      // Há navegador que avisa cedo sem dizer quanto o mouse andou.
      if (!steps.some((s) => s.movementX !== 0 || s.movementY !== 0)) return;
      this.early = true;
    }
    if (this.skip) {
      this.skip = false;
      if (!this.direct) return;
    }
    for (const { movementX, movementY } of steps) {
      if (this.direct) this.onTurn(movementX, movementY);
      else this.jumps.take(movementX, movementY, this.onTurn);
    }
  };

  dispose(): void {
    this.wanted = () => false;
    this.release();
    window.removeEventListener('pointerrawupdate', this.moved);
    window.removeEventListener('pointermove', this.moved);
    document.removeEventListener('pointerlockchange', this.changed);
    document.removeEventListener('pointerlockerror', this.failed);
  }
}
