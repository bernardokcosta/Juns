import { GAME_KEYS } from '../game/input';
import { KEYS, keepIn, type Key } from '../game/storage';
import { followLocale } from '../i18n';
import { Bridge } from './bridge';
import { CallNetwork } from './callNetwork';

/** O que o jogo usa quando roda dentro de uma chamada do Veyvox. */
export interface Call {
  bridge: Bridge;
  network: CallNetwork;
}

/** Com o jogo em foco, o Veyvox só ouve o "aperte para falar" se o jogo repassar as teclas. */
function relayKeys(bridge: Bridge): void {
  bridge.post('set_keys', { codes: GAME_KEYS });
  const tell = (e: KeyboardEvent) => {
    if (!e.repeat && e.code) bridge.post('key_event', { code: e.code, down: e.type === 'keydown' });
  };
  window.addEventListener('keydown', tell, true);
  window.addEventListener('keyup', tell, true);
}

/** Traz do Veyvox tudo que o jogo lê ao abrir. Precisa terminar antes de o jogo ser carregado. */
export async function openCall(): Promise<Call> {
  const bridge = await Bridge.open();
  const saved = new Map<Key, string | null>();
  await Promise.all(KEYS.map(async (key) => saved.set(key, await bridge.recall(key))));
  keepIn({
    get: (key) => saved.get(key) ?? null,
    set: (key, value) => {
      if (saved.get(key) === value) return;
      saved.set(key, value);
      bridge.remember(key, value);
    },
  });
  await followLocale(bridge.init.locale);
  bridge.on('locale_changed', ({ locale }) => void followLocale(locale));
  // No celular o Veyvox deixa três botões no alto da tela, por cima do jogo.
  bridge.on('presentation_changed', ({ immersive }) => document.documentElement.classList.toggle('immersive', immersive));
  bridge.post('set_presentation', { immersive: true, orientation: 'any', keepAwake: true });
  relayKeys(bridge);
  return { bridge, network: new CallNetwork(bridge) };
}
