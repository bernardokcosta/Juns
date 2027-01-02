/** O controle nos menus: a alavanca e o direcional andam pelos botões, A aperta e B volta. */

const LAYERS = '.settings, .veil, .wardrobe, .board, .menu, .poster';
const ITEMS = 'button:not(:disabled), input:not(:disabled), select';
/** Espera antes de repetir com a alavanca segurada, e entre uma repetição e outra, em milissegundos. */
const FIRST = 380;
const AGAIN = 130;
/** Quanto cada toque para o lado muda um controle de 0 a 100. */
const NUDGE = 5;

export interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** Distância entre dois trechos, zero se um passa pelo outro. */
const apart = (a0: number, a1: number, b0: number, b1: number) => Math.max(0, b0 - a1, a0 - b1);

/** O item mais perto nesta direção, ou -1. Sair da linha custa mais do que seguir em frente. */
export function nearest(from: Box, items: readonly Box[], dx: number, dy: number): number {
  let best = -1;
  let least = Infinity;
  items.forEach((to, i) => {
    const ahead = dx ? (to.left + to.right - from.left - from.right) * dx : (to.top + to.bottom - from.top - from.bottom) * dy;
    if (ahead < 4) return;
    const gap = dx ? apart(from.left, from.right, to.left, to.right) : apart(from.top, from.bottom, to.top, to.bottom);
    const aside = dx ? apart(from.top, from.bottom, to.top, to.bottom) : apart(from.left, from.right, to.left, to.right);
    const cost = gap + aside * 3 + ahead * 0.05;
    if (cost < least) {
      least = cost;
      best = i;
    }
  });
  return best;
}

/** Opções e marcas escondem o campo: o que se vê é o rótulo. */
const seen = (el: HTMLElement): HTMLElement => (el instanceof HTMLInputElement && (el.type === 'radio' || el.type === 'checkbox') ? (el.closest('label') ?? el) : el);

const shown = (el: HTMLElement): boolean => seen(el).getClientRects().length > 0;

export class PadMenu {
  private readonly held = new Set<string>();
  private way = '';
  private next = 0;
  private resting = true;

  /** Um quadro com um menu na tela. Devolve se o controle foi usado. */
  update(pad: Gamepad, now: number): boolean {
    // O botão que abriu este menu não vale também dentro dele.
    if (this.resting) this.rest(pad);
    this.resting = false;
    const [ax = 0, ay = 0] = pad.axes;
    const down = (i: number) => Boolean(pad.buttons[i]?.pressed);
    const x = down(14) ? -1 : down(15) ? 1 : Math.abs(ax) > 0.5 && Math.abs(ax) > Math.abs(ay) ? Math.sign(ax) : 0;
    const y = x ? 0 : down(12) ? -1 : down(13) ? 1 : Math.abs(ay) > 0.5 ? Math.sign(ay) : 0;
    const way = x || y ? `${x},${y}` : '';
    let used = false;
    if (way && (way !== this.way || now >= this.next)) {
      this.next = now + (way === this.way ? AGAIN : FIRST);
      this.move(x, y);
      used = true;
    }
    this.way = way;
    if (this.tapped('accept', down(0))) {
      this.accept();
      used = true;
    }
    // Voltar é o Escape de cada tela. No Start, só quem está pausado continua.
    if (this.tapped('back', down(1)) || (this.tapped('start', down(9)) && document.querySelector('.veil'))) {
      (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', bubbles: true }));
      used = true;
    }
    return used;
  }

  /** Fora dos menus: o que está apertado agora não conta quando um abrir. */
  rest(pad: Gamepad): void {
    this.tapped('accept', Boolean(pad.buttons[0]?.pressed));
    this.tapped('back', Boolean(pad.buttons[1]?.pressed));
    this.tapped('start', Boolean(pad.buttons[9]?.pressed));
    this.way = '';
    this.resting = true;
  }

  private tapped(name: string, down: boolean): boolean {
    const fresh = down && !this.held.has(name);
    if (down) this.held.add(name);
    else this.held.delete(name);
    return fresh;
  }

  /** O que dá para apertar na tela da frente. */
  private items(): HTMLElement[] {
    for (const layer of [...document.querySelectorAll(LAYERS)].reverse()) {
      const list = [...layer.querySelectorAll<HTMLElement>(ITEMS)];
      if (layer.matches('.menu, .board')) list.push(...document.querySelectorAll<HTMLElement>('.app > .corner button'));
      const found = list.filter(shown);
      if (found.length) return found;
    }
    return [];
  }

  private focus(el: HTMLElement): void {
    el.focus({ preventScroll: true });
    seen(el).scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  private move(x: number, y: number): void {
    const items = this.items();
    const at = document.activeElement as HTMLElement | null;
    if (!at || !items.includes(at)) {
      const first = items.find((el) => el.matches('.main-gate, .push:not(.steel)')) ?? items[0];
      if (first) this.focus(first);
      return;
    }
    if (x && at instanceof HTMLInputElement && at.type === 'range') {
      if (x * (document.dir === 'rtl' ? -1 : 1) > 0) at.stepUp(NUDGE);
      else at.stepDown(NUDGE);
      at.dispatchEvent(new Event('input', { bubbles: true }));
      return;
    }
    if (x && at instanceof HTMLSelectElement) {
      at.selectedIndex = Math.max(0, Math.min(at.options.length - 1, at.selectedIndex + x));
      at.dispatchEvent(new Event('change', { bubbles: true }));
      return;
    }
    const to = nearest(seen(at).getBoundingClientRect(), items.map((el) => seen(el).getBoundingClientRect()), x, y);
    if (to >= 0) this.focus(items[to]!);
  }

  private accept(): void {
    const items = this.items();
    const at = document.activeElement as HTMLElement | null;
    if (at && items.includes(at)) at.click();
    // No cartaz só há uma coisa a fazer.
    else if (items.length === 1) items[0]!.click();
    else this.move(0, 1);
  }
}
