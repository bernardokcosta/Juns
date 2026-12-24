import { Sfx } from '../game/audio';
import { REEL_SECONDS } from '../game/session';
import type { Bridge } from './bridge';

const RATE = 32_000;
/** Mais longo que qualquer som com o eco. O silêncio do fim é cortado. */
const LONGEST = 4.5;
const SILENCE = 0.0015;
const CLINKS = 4;
/** O zumbido sobe de tom com a tensão: três gravações cobrem o caminho. */
const HUMS = [0.45, 0.72, 1];
/** O ambiente é feito de pedaços que se cruzam: cada um dura o dobro do intervalo entre eles. */
const PIECE = 1.5;

/** O que gravar. O nome é o mesmo usado na hora de tocar. */
const TAKES: Record<string, (s: Sfx) => void> = {
  lock: (s) => s.lock(false),
  lockYou: (s) => s.lock(true),
  shot: (s) => s.shot(false),
  shotYou: (s) => s.shot(true),
  ignite: (s) => s.ignite(1, false),
  ignitePainting: (s) => s.ignite(1, true),
  trapdoor: (s) => s.trapdoor(1),
  heart: (s) => s.heart(1),
  poster: (s) => s.poster(0),
  reel: (s) => s.reel(REEL_SECONDS),
  ...Object.fromEntries(
    (
      ['lunge', 'shove', 'draw', 'power', 'slam', 'yank', 'drop', 'grind', 'survive', 'bolt', 'hit', 'boom', 'splat', 'door', 'hatch', 'wrong', 'roast', 'beep', 'siren', 'click'] as const
    ).map((name) => [name, (s: Sfx) => s[name]()]),
  ),
  ...Object.fromEntries(Array.from({ length: CLINKS }, (_, i) => [`clink${i}`, (s: Sfx) => s.clink(1)])),
};

/** WAV de um canal, 16 bits. */
export function wav(samples: Float32Array, rate: number): ArrayBuffer {
  const out = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const text = (at: number, s: string) => [...s].forEach((c, i) => out.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF');
  out.setUint32(4, 36 + samples.length * 2, true);
  text(8, 'WAVEfmt ');
  out.setUint32(16, 16, true);
  out.setUint16(20, 1, true);
  out.setUint16(22, 1, true);
  out.setUint32(24, rate, true);
  out.setUint32(28, rate * 2, true);
  out.setUint16(32, 2, true);
  out.setUint16(34, 16, true);
  text(36, 'data');
  out.setUint32(40, samples.length * 2, true);
  samples.forEach((v, i) => out.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, v)) * 32767), true));
  return out.buffer as ArrayBuffer;
}

async function record(play: (s: Sfx) => void, seconds: number): Promise<Float32Array> {
  const ctx = new OfflineAudioContext(1, Math.ceil(RATE * seconds), RATE);
  const sfx = new Sfx(() => ctx);
  sfx.unlock();
  play(sfx);
  return (await ctx.startRendering()).getChannelData(0);
}

function trim(samples: Float32Array): Float32Array {
  let end = samples.length;
  while (end > RATE / 20 && Math.abs(samples[end - 1]!) < SILENCE) end--;
  return samples.slice(0, end);
}

/** Um pedaço que começa e termina em silêncio e, somado ao vizinho, mantém o volume. */
function piece(samples: Float32Array): Float32Array {
  const length = Math.round(RATE * PIECE * 2);
  const out = samples.slice(samples.length - length);
  return out.map((v, i) => v * Math.sin((Math.PI * i) / length) ** 2);
}

/**
 * Os mesmos sons, tocados pelo Veyvox. Assim saem no aparelho de som escolhido na chamada, no volume
 * de lá, e se calam para quem se ensurdeceu. Cada som é gravado uma vez, ao abrir o jogo.
 */
export class CallSfx extends Sfx {
  private readonly ready = new Set<string>();
  private pieceIn = 0;
  private reelTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly bridge: Bridge) {
    super();
    bridge.on('audio_sfx_registered', ({ id, ok, code }) => {
      if (ok) this.ready.add(id);
      else console.warn(`o Veyvox recusou o som ${id}: ${code}`);
    });
    void this.prepare();
  }

  private async prepare(): Promise<void> {
    const send = (id: string, samples: Float32Array) => {
      const wavBytes = wav(samples, RATE);
      this.bridge.post('audio_register_sfx', { id, wavBytes }, [wavBytes]);
    };
    for (const [id, play] of Object.entries(TAKES)) send(id, trim(await record(play, LONGEST)));
    const settle = 2;
    for (const [i, dread] of HUMS.entries()) send(`hum${i}`, piece(await record((s) => s.drone(0, dread), settle + PIECE * 2)));
  }

  private play(id: string, volume = 1): void {
    const level = Math.min(1, volume * this.volume);
    if (level > 0.004 && this.ready.has(id)) this.bridge.post('audio_play_sfx', { sfxId: id, volume: level });
  }

  /** Nada aqui toca direto no navegador, então não há o que liberar. */
  override unlock(): void {}
  override setVolume(volume: number): void {
    this.volume = volume;
  }
  override quiet(): void {
    clearTimeout(this.reelTimer);
    this.pieceIn = 0;
  }

  override drone(dt: number, dread: number): void {
    this.pieceIn -= dt;
    if (this.pieceIn > 0) return;
    this.pieceIn = Math.max(0, this.pieceIn + PIECE);
    // O ar do lugar já vem na gravação do zumbido, então ela nunca se cala por completo.
    const i = HUMS.findIndex((level) => dread <= level + 0.001);
    const at = i < 0 ? HUMS.length - 1 : i;
    this.play(`hum${at}`, Math.max(0.35, (dread / HUMS[at]!) ** 2));
  }

  override lock(you: boolean): void {
    this.play(you ? 'lockYou' : 'lock');
  }
  override shot(you: boolean): void {
    this.play(you ? 'shotYou' : 'shot');
  }
  override ignite(near: number, painting: boolean): void {
    this.play(painting ? 'ignitePainting' : 'ignite', near);
  }
  override trapdoor(near: number): void {
    this.play('trapdoor', near);
  }
  override heart(amount: number): void {
    this.play('heart', amount);
  }
  override clink(amount: number): void {
    this.play(`clink${Math.floor(Math.random() * CLINKS)}`, 0.28 + 0.72 * amount);
  }
  override reel(): void {
    this.play('reel');
  }
  override poster(delay: number): void {
    clearTimeout(this.reelTimer);
    this.reelTimer = setTimeout(() => this.play('poster'), delay * 1000);
  }
  override lunge(): void { this.play('lunge'); }
  override shove(): void { this.play('shove'); }
  override draw(): void { this.play('draw'); }
  override power(): void { this.play('power'); }
  override slam(): void { this.play('slam'); }
  override yank(): void { this.play('yank'); }
  override drop(): void { this.play('drop'); }
  override grind(): void { this.play('grind'); }
  override survive(): void { this.play('survive'); }
  override bolt(): void { this.play('bolt'); }
  override hit(): void { this.play('hit'); }
  override boom(): void { this.play('boom'); }
  override splat(): void { this.play('splat'); }
  override door(): void { this.play('door'); }
  override hatch(): void { this.play('hatch'); }
  override wrong(): void { this.play('wrong'); }
  override roast(): void { this.play('roast'); }
  override beep(): void { this.play('beep'); }
  override siren(): void { this.play('siren'); }
  override click(): void { this.play('click'); }
}
