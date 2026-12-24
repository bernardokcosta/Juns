/** Tudo que o jogo lembra. Quem guarda em outro lugar precisa buscar estas antes de abrir. */
export const KEYS = ['name', 'count', 'plan', 'look', 'language', 'graphics', 'aim', 'volume', 'muted'] as const;
export type Key = (typeof KEYS)[number];

interface Shelf {
  get(key: Key): string | null;
  set(key: Key, value: string): void;
}
let shelf: Shelf | null = null;

/** Dentro do Veyvox o navegador não guarda nada para o jogo: quem guarda é o Veyvox. */
export function keepIn(other: Shelf): void {
  shelf = other;
}

/** Lembranças pequenas. Com o armazenamento bloqueado, só não lembra na próxima vez. */
export function recall(key: Key): string | null {
  if (shelf) return shelf.get(key);
  try {
    return localStorage.getItem(`juns:${key}`);
  } catch {
    return null;
  }
}

export function remember(key: Key, value: string): void {
  if (shelf) {
    shelf.set(key, value);
    return;
  }
  try {
    localStorage.setItem(`juns:${key}`, value);
  } catch {
    // Ver acima.
  }
}

/** Identifica esta aba para o anfitrião, para recuperar o lugar depois de recarregar. */
export function tabToken(): string {
  const fresh = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
  try {
    const saved = sessionStorage.getItem('juns:token');
    if (saved) return saved;
    const token = fresh();
    sessionStorage.setItem('juns:token', token);
    return token;
  } catch {
    return fresh();
  }
}
