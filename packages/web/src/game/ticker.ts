/** Um passo da partida: mais devagar, os comandos dos outros esperariam para valer. */
const EVERY_MS = 16;

/**
 * Bate cerca de 60 vezes por segundo mesmo com a aba escondida, quando o navegador para o
 * requestAnimationFrame e segura os timers da página. Sem isso, o anfitrião trocar de aba
 * congelaria a partida de todos.
 */
export function startTicker(tick: () => void): () => void {
  try {
    const source = URL.createObjectURL(new Blob([`setInterval(() => postMessage(0), ${EVERY_MS})`], { type: 'text/javascript' }));
    const worker = new Worker(source);
    URL.revokeObjectURL(source);
    let plain: ReturnType<typeof setInterval> | undefined;
    worker.onmessage = tick;
    // Onde Worker é proibido, cai para o timer comum, que serve com a aba visível.
    worker.onerror = () => {
      plain ??= setInterval(tick, EVERY_MS);
    };
    return () => {
      worker.terminate();
      clearInterval(plain);
    };
  } catch {
    const plain = setInterval(tick, EVERY_MS);
    return () => clearInterval(plain);
  }
}
