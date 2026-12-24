/** Alguém com conta, quando a rede garante quem é. */
export interface Person {
  id: string;
  name: string;
}

/** Uma conexão entre duas pessoas. No Pages é WebRTC; no Veyvox, o canal da chamada. */
export interface Link {
  /** Quem está do outro lado, garantido pela rede. No WebRTC ninguém garante. */
  readonly who?: Person;
  /** Garantido e em ordem. */
  send(message: unknown): void;
  /**
   * Mais rápido, mas pode se perder ou chegar fora de ordem. Devolve false se a rede ainda
   * não deu conta do anterior: enfileirar só aumentaria o atraso, melhor tentar no próximo passo.
   */
  sendFast(text: string): boolean;
  onMessage: (message: unknown) => void;
  onFast: (text: unknown) => void;
  onClose: () => void;
  close(): void;
}

export interface Network {
  /** A própria pessoa, nas redes que têm contas. */
  readonly me?: Person;
  /** Abre uma sala. Recusa com `code-taken` se o código já estiver em uso. */
  host(code: string, onLink: (link: Link) => void): Promise<{ close(): void }>;
  join(code: string): Promise<Link>;
}

export type NetErrorReason = 'code-taken' | 'no-room' | 'offline' | 'unsupported';

export class NetError extends Error {
  constructor(readonly reason: NetErrorReason) {
    super(reason);
  }
}
