/** Uma conexão com a sala, onde quer que ela esteja: no servidor do Veyvox, no navegador de alguém ou nesta página. */
export interface Link {
  /** Garantido e em ordem. */
  send(message: object): void;
  /** Mais rápido, mas pode se perder ou chegar fora de ordem. Os bytes podem ser reaproveitados depois da chamada. */
  sendFast(bytes: Uint8Array): void;
  onMessage: (message: unknown) => void;
  onFast: (bytes: Uint8Array) => void;
  /** Acabou sem que este lado pedisse. */
  onClose: () => void;
  close(): void;
}

/** De onde vem a conexão com uma sala. */
export interface Door {
  /** Código para convidar alguém, vazio se não houver. */
  readonly code: string;
  /** Segundos tentando voltar depois de uma queda. */
  readonly patience: number;
  /** Entra, ou entra de novo depois de uma queda. */
  open(): Promise<Link>;
  /** Chamado várias vezes por passo, com a hora em segundos. */
  update(now: number): void;
  close(): void;
}

export type NetErrorReason = 'code-taken' | 'no-room' | 'offline' | 'unsupported' | 'old-host';

export class NetError extends Error {
  constructor(readonly reason: NetErrorReason) {
    super(reason);
  }
}
