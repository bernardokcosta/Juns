import type { DataConnection, Peer } from 'peerjs';
import { NetError, type Link } from './link';

/** O servidor público do PeerJS só apresenta os dois lados; a partida vai direto entre eles. */
const PREFIX = 'juns-festa-';
const OPEN_LIMIT = 12_000;
/** Combinado dos dois lados, longe dos números que o navegador distribui sozinho. */
const FAST_CHANNEL = 64;
/** Mais que isto esperando para sair é sinal de rede entupida: o próximo pacote já traz tudo de novo. */
const FAST_BACKLOG = 1200;
/** Um sinal de vida a cada tantos milissegundos, e quanto silêncio quer dizer que o outro lado se foi. */
const PING_EVERY = 2000;
const SILENCE_LIMIT = 8000;

function toNetError(error: unknown): NetError {
  if (error instanceof NetError) return error;
  const type = (error as { type?: string } | null)?.type;
  if (type === 'unavailable-id') return new NetError('code-taken');
  if (type === 'peer-unavailable') return new NetError('no-room');
  if (type === 'browser-incompatible') return new NetError('unsupported');
  return new NetError('offline');
}

function wrap(conn: DataConnection, onClosed: () => void): Link {
  // Segundo canal, sem reenvio nem ordem, na mesma conexão. Dispensa nova negociação.
  const fast = conn.peerConnection.createDataChannel('juns-fast', {
    negotiated: true,
    id: FAST_CHANNEL,
    ordered: false,
    maxRetransmits: 0,
  });
  fast.binaryType = 'arraybuffer';
  let closed = false;
  let heard = performance.now();
  const link: Link = {
    onMessage: () => {},
    onFast: () => {},
    onClose: () => {},
    send: (message) => {
      if (!closed && conn.open) void conn.send(message);
    },
    sendFast: (bytes) => {
      if (fast.readyState === 'open' && fast.bufferedAmount <= FAST_BACKLOG) fast.send(bytes as Uint8Array<ArrayBuffer>);
    },
    close: () => {
      if (closed) return;
      closed = true;
      clearInterval(pulse);
      conn.close();
      onClosed();
    },
  };
  const lost = () => {
    if (closed) return;
    link.close();
    link.onClose();
  };
  // O WebRTC demora a perceber quem sumiu sem avisar.
  const pulse = setInterval(() => {
    if (performance.now() - heard > SILENCE_LIMIT) lost();
    else link.send({ type: 'ping' });
  }, PING_EVERY);
  fast.onmessage = (e) => {
    heard = performance.now();
    if (e.data instanceof ArrayBuffer) link.onFast(new Uint8Array(e.data));
  };
  conn.on('data', (data) => {
    heard = performance.now();
    if ((data as { type?: unknown } | null)?.type !== 'ping') link.onMessage(data);
  });
  conn.on('close', lost);
  conn.on('error', lost);
  conn.peerConnection.addEventListener('connectionstatechange', () => {
    if (conn.peerConnection.connectionState === 'failed') lost();
  });
  return link;
}

/** Carregado só quando alguém usa sala, para o jogo sozinho abrir mais leve. */
async function createPeer(id?: string): Promise<Peer> {
  const { Peer, util } = await import('peerjs');
  if (!util.supports.data) throw new NetError('unsupported');
  return id ? new Peer(id) : new Peer();
}

/** Abre uma sala. Recusa com `code-taken` se o código já estiver em uso. */
export async function hostPeers(code: string, onLink: (link: Link) => void): Promise<{ close(): void }> {
  const peer = await createPeer(PREFIX + code);
  return new Promise((resolve, reject) => {
    let opened = false;
    const fail = (error: unknown) => {
      if (opened) return;
      clearTimeout(timer);
      peer.destroy();
      reject(toNetError(error));
    };
    const timer = setTimeout(() => fail(new NetError('offline')), OPEN_LIMIT);
    peer.on('open', () => {
      opened = true;
      clearTimeout(timer);
      resolve({ close: () => peer.destroy() });
    });
    peer.on('error', fail);
    // Cair do servidor não derruba quem já está jogando, mas ninguém novo entraria.
    peer.on('disconnected', () => {
      if (!opened) return;
      setTimeout(() => {
        if (!peer.destroyed && peer.disconnected) peer.reconnect();
      }, 3000);
    });
    peer.on('connection', (conn) => {
      conn.on('open', () => onLink(wrap(conn, () => {})));
    });
  });
}

export async function joinPeer(code: string): Promise<Link> {
  const peer = await createPeer();
  return new Promise((resolve, reject) => {
    let settled = false;
    const fail = (error: unknown) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      peer.destroy();
      reject(toNetError(error));
    };
    const timer = setTimeout(() => fail(new NetError('offline')), OPEN_LIMIT);
    peer.on('error', fail);
    peer.on('open', () => {
      const conn = peer.connect(PREFIX + code, { reliable: true, serialization: 'json' });
      conn.on('error', fail);
      conn.on('open', () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(wrap(conn, () => peer.destroy()));
      });
    });
  });
}
