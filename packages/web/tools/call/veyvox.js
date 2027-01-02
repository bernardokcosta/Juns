/**
 * No lugar do `veyvox.js` que o servidor do Veyvox põe ao lado da página do jogo: só o que o JUNS usa. Quem responde é
 * o `veyvox.html`, com mensagens que só existem entre os dois arquivos.
 */
const say = (type, more = {}) => parent.postMessage({ type: `veyvox:${type}`, ...more }, '*');
const nothing = () => {};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Ouvintes por assunto. `on` devolve como parar de ouvir. */
function listening() {
  const all = new Map();
  return {
    on(type, listener) {
      if (!all.has(type)) all.set(type, new Set());
      all.get(type).add(listener);
      return () => all.get(type).delete(listener);
    },
    tell: (type, value) => all.get(type)?.forEach((listener) => listener(value)),
  };
}

/** A hora da sala, pela resposta mais rápida das últimas oito, sem salto nem volta. */
class Clock {
  samples = [];
  offset = null;
  readAt = 0;
  last = 0;
  learn(mark, time) {
    const now = performance.now();
    this.samples = [...this.samples, { trip: now - mark, offset: time + (now - mark) / 2 - now }].slice(-8);
    this.offset ??= this.samples[0].offset;
  }
  get best() {
    return this.samples.reduce((a, b) => (b.trip <= a.trip ? b : a));
  }
  get trip() {
    return this.samples.reduce((sum, { trip }) => sum + trip, 0) / this.samples.length;
  }
  get jitter() {
    return this.samples.reduce((sum, { trip }) => sum + Math.abs(trip - this.trip), 0) / this.samples.length;
  }
  read() {
    const now = performance.now();
    const most = 0.05 * (now - this.readAt);
    this.offset += Math.max(-most, Math.min(most, this.best.offset - this.offset));
    this.readAt = now;
    return (this.last = Math.max(this.last, now + this.offset));
  }
}

/** A conexão. Quando cai, pede outra porta até a sala deixar de existir, e continua sendo a mesma para o jogo. */
function connectBy(askPort, ask) {
  const { on, tell } = listening();
  const clock = new Clock();
  let port = null;
  let isOpen = false;
  let isOver = false;

  const line = {
    get isOpen() { return isOpen; },
    get time() { return clock.read(); },
    get roundTrip() { return clock.trip; },
    get jitter() { return clock.jitter; },
    on,
    send(data, { reliable = false } = {}) {
      if (!isOpen) return false;
      const copy = new Uint8Array(data).buffer;
      port.postMessage({ data: copy, reliable }, [copy]);
      return true;
    },
    close() {
      isOver = true;
      isOpen = false;
      port?.postMessage({ close: true });
      tell('close', { code: null });
    },
  };

  async function enter() {
    for (;;) {
      port = await askPort();
      if (isOver) return port?.postMessage({ close: true });
      if (port) break;
      const { ok, code } = await ask('state');
      if (!ok) throw Object.assign(new Error(code), { code });
      await sleep(250);
    }
    const mine = port;
    // Só está aberta com a hora da sala em mãos.
    await new Promise((ready) => {
      const ping = () => mine.postMessage({ mark: performance.now() });
      const pinging = setInterval(ping, 250);
      mine.onmessage = ({ data: message }) => {
        if (message.isClosed) {
          clearInterval(pinging);
          const was = isOpen;
          isOpen = false;
          if (isOver) return;
          if (was) tell('away');
          ready();
          if (was) enter().then(() => tell('open'), ({ code }) => { isOver = true; tell('close', { code }); });
        } else if ('mark' in message) {
          clock.learn(message.mark, message.time);
          isOpen = true;
          ready();
        } else tell('message', { data: message.data, from: 'game', reliable: message.reliable });
      };
      ping();
    });
    // Caiu antes de saber a hora.
    if (!isOpen && !isOver) return enter();
  }
  return enter().then(() => line);
}

export function open() {
  return new Promise((done) => {
    const { on, tell } = listening();
    const questions = new Map();
    let last = 0;
    const question = (type, more) => new Promise((answer) => {
      questions.set(++last, answer);
      say(type, { id: last, ...more });
    });
    const ask = (endpoint, body) => question('ask', { endpoint, body }).then(([message]) => message);
    const asked = async (endpoint, body) => {
      const { ok, data, code } = await ask(endpoint, body);
      if (ok) return data;
      throw Object.assign(new Error(code), { code, status: 404 });
    };
    const askPort = () => question('connect').then(([, port]) => port ?? null);

    let veyvox = null;
    addEventListener('message', ({ source, data, ports }) => {
      if (source !== parent) return;
      switch (data?.type) {
        case 'veyvox:start': {
          const { user, locale, stored, isVisible, immersive } = data;
          veyvox = {
            user, locale, isVisible, focusLostTo: isVisible ? null : 'hidden', reducedMotion: false,
            audio: { isDeafened: false, volume: 0 },
            storage: { get: (key) => stored[key] ?? null, set: (key, value) => (stored[key] = value), remove: (key) => delete stored[key] },
            sounds: { make: async () => {}, playMade: nothing },
            on,
            state: () => asked('state'),
            command: (body) => asked('command', body),
            ranking: () => asked('ranking'),
            connect: () => connectBy(askPort, ask),
            present: () => setTimeout(() => tell('presentation', { immersive, orientation: 'any', keepAwake: true })),
            useKeys: nothing,
            leave: () => say('leave'),
          };
          done(veyvox);
          break;
        }
        case 'veyvox:answer':
          questions.get(data.id)?.([data, ports[0]]);
          questions.delete(data.id);
          break;
        case 'veyvox:visible':
          veyvox.isVisible = data.isVisible;
          tell('visibility', data.isVisible);
          break;
        case 'veyvox:focus':
          veyvox.focusLostTo = data.focusLostTo;
          tell('focus', data.focusLostTo === null);
          break;
      }
    });
    say('open');
  });
}
