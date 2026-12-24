/**
 * Bate cerca de 30 vezes por segundo mesmo com a aba escondida, quando o navegador para o
 * requestAnimationFrame e segura os timers da página. Sem isso, o anfitrião trocar de aba
 * congelaria a partida de todos.
 */
export function startTicker(tick: () => void): () => void {
  try {
    const source = URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 33)'], { type: 'text/javascript' }));
    const worker = new Worker(source);
    URL.revokeObjectURL(source);
    let plain: ReturnType<typeof setInterval> | undefined;
    worker.onmessage = tick;
    // Onde Worker é proibido, cai para o timer comum, que serve com a aba visível.
    worker.onerror = () => {
      plain ??= setInterval(tick, 33);
    };
    return () => {
      worker.terminate();
      clearInterval(plain);
    };
  } catch {
    const plain = setInterval(tick, 33);
    return () => clearInterval(plain);
  }
}
