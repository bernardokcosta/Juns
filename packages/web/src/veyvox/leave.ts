import type { Veyvox } from './veyvox';

/** Quanto se espera pela resposta do servidor antes de fechar o jogo mesmo assim. */
const PATIENCE_MS = 800;

/** Sai da sala. O último a sair a fecha na hora, sem deixar o cartão dela na chamada; depois o Veyvox fecha o jogo. */
export async function leaveCall(veyvox: Pick<Veyvox, 'command' | 'leave'>): Promise<void> {
  await Promise.race([veyvox.command({ type: 'leave' }).catch(() => {}), new Promise((resolve) => setTimeout(resolve, PATIENCE_MS))]);
  veyvox.leave();
}
