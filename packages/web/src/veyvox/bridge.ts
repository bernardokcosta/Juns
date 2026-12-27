/**
 * Conversa com a página do Veyvox, que é quem mostra o jogo dentro de um iframe sem rede própria.
 * Contrato: docs/systems/games-platform.md do Veyvox, versão 1.18.6. O que veio depois da 1.18.4 é opcional.
 */

export interface CallPeer {
  userId: string;
  displayName: string;
  connected: boolean;
  /** Os pacotes rápidos vão direto a esta pessoa, sem passar pelo servidor da chamada. Só no Veyvox que sabe ligar. */
  direct?: boolean;
}

export type CallState = 'open' | 'reconnecting' | 'closed';

export interface HostInit {
  roomId: string;
  user: { id: string; displayName: string };
  locale: string;
  audio: { deafened: boolean; sfxVolume: number };
  visible: boolean;
}

/** Por que o jogo está sem foco. Com mais de um motivo, vem o primeiro desta ordem. */
export type FocusReason = 'hidden' | 'window' | 'covered' | 'reconnecting' | 'deafened';

/** O que o Veyvox avisa, com o nome da mensagem sem o `host:`. */
interface Signals {
  ws_invalidated: object;
  focus_changed: { focused: boolean; reason?: FocusReason };
  visibility_changed: { visible: boolean };
  locale_changed: { locale: string };
  presentation_changed: { immersive: boolean };
  audio_sfx_registered: { id: string; ok: boolean; code?: string };
  realtime_opened: { requestId: string; ok: boolean; code?: string };
  realtime_peers: { peers: CallPeer[] };
  realtime_message: { from: string; channel: 'fast' | 'reliable'; data: unknown };
  realtime_state: { state: CallState; congested: boolean };
}

export interface RankingEntry {
  rank: number | null;
  name: string;
  userId: string;
  xp: number;
}

const READY_LIMIT = 10_000;
const ANSWER_LIMIT = 15_000;
const STORAGE_LIMIT = 4_000;

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}

/** O Veyvox abre o jogo com a sala em `?r=`. */
export const insideVeyvox = (): boolean => window.parent !== window && new URLSearchParams(location.search).has('r');

export class Bridge {
  private readonly listeners = new Map<string, Set<(message: never) => void>>();
  private readonly waiting = new Map<string, { resolve: (message: Record<string, unknown>) => void; timer: number }>();
  private requests = 0;

  private constructor(readonly init: HostInit) {
    window.addEventListener('message', this.receive);
  }

  /** Apresenta o jogo e espera a resposta. Falha se quem está em volta não for o Veyvox. */
  static open(): Promise<Bridge> {
    return new Promise((resolve, reject) => {
      const timer = window.setTimeout(() => {
        window.removeEventListener('message', first);
        reject(new Error('o Veyvox não respondeu'));
      }, READY_LIMIT);
      const first = (e: MessageEvent) => {
        if (e.source !== window.parent || (e.data as { type?: string } | null)?.type !== 'host:init') return;
        window.clearTimeout(timer);
        window.removeEventListener('message', first);
        resolve(new Bridge(e.data as HostInit));
      };
      window.addEventListener('message', first);
      window.parent.postMessage({ type: 'game:ready', protocolVersion: 1 }, '*');
    });
  }

  /** O endereço da página de fora não é conhecido aqui, e nada do que vai é segredo. */
  post(type: string, fields: Record<string, unknown> = {}, transfer: Transferable[] = []): void {
    window.parent.postMessage({ type: `game:${type}`, ...fields }, '*', transfer);
  }

  on<K extends keyof Signals>(type: K, listener: (message: Signals[K]) => void): () => void {
    let set = this.listeners.get(type);
    if (!set) this.listeners.set(type, (set = new Set()));
    set.add(listener as never);
    return () => void set.delete(listener as never);
  }

  private readonly receive = (e: MessageEvent): void => {
    if (e.source !== window.parent) return;
    const message = e.data as ({ type?: unknown; requestId?: unknown } & Record<string, unknown>) | null;
    if (typeof message !== 'object' || message === null || typeof message.type !== 'string') return;
    if (message.type === 'host:api_response' || message.type === 'host:storage_response') {
      const asked = this.waiting.get(String(message.requestId));
      this.waiting.delete(String(message.requestId));
      window.clearTimeout(asked?.timer);
      asked?.resolve(message);
      return;
    }
    if (message.type === 'host:audio_changed') this.init.audio = { deafened: message.deafened === true, sfxVolume: Number(message.sfxVolume) };
    for (const listener of this.listeners.get(message.type.slice(5)) ?? []) listener(message as never);
  };

  private ask(type: string, fields: Record<string, unknown>, limit: number): Promise<Record<string, unknown>> {
    const requestId = `r${++this.requests}`;
    return new Promise((resolve) => {
      const timer = window.setTimeout(() => {
        this.waiting.delete(requestId);
        resolve({ ok: false, status: 0, code: 'timeout', value: null });
      }, limit);
      this.waiting.set(requestId, { resolve, timer });
      this.post(type, { requestId, ...fields });
    });
  }

  private async api(fields: Record<string, unknown>): Promise<unknown> {
    const answer = await this.ask('api_request', fields, ANSWER_LIMIT);
    if (answer.ok !== true) throw new ApiError(Number(answer.status), String(answer.code ?? answer.error ?? ''));
    return answer.data;
  }

  readRoom(query: Record<string, string>): Promise<unknown> {
    return this.api({ endpoint: 'state', method: 'GET', query });
  }
  command(body: Record<string, unknown>): Promise<unknown> {
    return this.api({ endpoint: 'command', method: 'POST', body });
  }

  /** Os primeiros do servidor e, se não estiver entre eles, a própria pessoa no fim. */
  async ranking(limit: number): Promise<RankingEntry[]> {
    interface Raw {
      rank: number | null;
      nickname: string | null;
      totalXp: number;
      user: { id: string; username: string; displayName: string | null };
    }
    const page = (await this.api({ endpoint: 'ranking', method: 'GET', query: { limit: String(limit), offset: '0' } })) as { entries: Raw[]; me: Raw };
    const read = (e: Raw): RankingEntry => ({
      rank: e.rank,
      name: e.nickname ?? e.user.displayName ?? e.user.username,
      userId: e.user.id,
      xp: e.totalXp,
    });
    const entries = page.entries.map(read);
    if (page.me.totalXp > 0 && !entries.some((e) => e.userId === page.me.user.id)) entries.push(read(page.me));
    return entries;
  }

  async recall(key: string): Promise<string | null> {
    const { value } = await this.ask('storage_get', { key }, STORAGE_LIMIT);
    return typeof value === 'string' ? value : null;
  }
  remember(key: string, value: string): void {
    this.post('storage_set', { key, value });
  }
}
