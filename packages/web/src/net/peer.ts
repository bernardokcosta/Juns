import type { DataConnection, Peer } from 'peerjs';
import { NetError, type Link, type Network } from './link';

/** O servidor público do PeerJS só apresenta os dois lados; a partida vai direto entre eles. */
const PREFIX = 'juns-festa-';
const OPEN_LIMIT = 12_000;
/** Combinado dos dois lados, longe dos números que o navegador distribui sozinho. */
const FAST_CHANNEL = 64;
/** Mais que isto esperando para sair é sinal de rede entupida. Um retrato tem de 200 a 450 bytes. */
const FAST_BACKLOG = 600;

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
  const link: Link = {
    direct: true,
    onMessage: () => {},
    onFast: () => {},
    onClose: () => {},
    send: (message) => {
      if (!closed && conn.open) void conn.send(message);
    },
    sendFast: (bytes) => {
      if (fast.readyState !== 'open' || fast.bufferedAmount > FAST_BACKLOG) return false;
      fast.send(bytes);
      return true;
    },
    close: () => {
      if (closed) return;
      closed = true;
      conn.close();
      onClosed();
    },
  };
  const lost = () => {
    if (closed) return;
    link.close();
    link.onClose();
  };
  fast.onmessage = (e) => link.onFast(e.data);
  conn.on('data', (data) => link.onMessage(data));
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

export const peerNetwork: Network = {
  async host(code, onLink) {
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
  },

  async join(code) {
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
  },
};
