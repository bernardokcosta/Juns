const waiting: (() => void)[] = [];
const { port1, port2 } = new MessageChannel();
port1.onmessage = () => waiting.shift()?.();

/** Logo depois do que já espera na página. Um `setTimeout` seguido de outro fica parado 4 ms por vez, e um segundo com a aba escondida. */
export function soon(work: () => void): void {
  waiting.push(work);
  port2.postMessage(0);
}

/** Lançado quando a fatia acaba antes de montar mais uma peça. */
const LATER = Symbol('fatia');
let until = Infinity;
let made = false;

/** Guarda o que é caro de montar. Dentro de uma fatia, para na primeira peça que passar do prazo. */
export function keep<K, T>(store: Map<K, T>, key: K, make: () => T): T {
  if (!store.has(key)) {
    // Sempre sai ao menos uma por fatia, senão um computador lento ficaria tentando para sempre.
    if (made && performance.now() > until) throw LATER;
    store.set(key, make());
    made = true;
  }
  return store.get(key)!;
}

/** Roda `work` por perto de `ms`. Devolve se acabou: repetir continua de onde parou, porque as peças ficam guardadas. */
export function slice(work: () => void, ms: number): boolean {
  until = performance.now() + ms;
  made = false;
  try {
    work();
    return true;
  } catch (error) {
    if (error === LATER) return false;
    throw error;
  } finally {
    until = Infinity;
  }
}
