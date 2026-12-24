/** Lembranças pequenas. Com o armazenamento bloqueado, só não lembra na próxima vez. */
export function recall(key: string): string | null {
  try {
    return localStorage.getItem(`juns:${key}`);
  } catch {
    return null;
  }
}

export function remember(key: string, value: string): void {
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
