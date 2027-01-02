import { GAME_KEYS } from '../game/input';
import { keepIn } from '../game/storage';
import { followLocale } from '../i18n';
import { openVeyvox } from './bridge';
import type { Veyvox } from './veyvox';

/** Traz do Veyvox tudo que o jogo lê ao abrir. Precisa terminar antes de o jogo ser carregado. */
export async function openCall(): Promise<Veyvox> {
  const veyvox = await openVeyvox();
  keepIn(veyvox.storage);
  await followLocale(veyvox.locale);
  veyvox.on('locale', (locale) => void followLocale(locale));
  // No celular o Veyvox deixa três botões no alto da tela, por cima do jogo.
  veyvox.on('presentation', ({ immersive }) => document.documentElement.classList.toggle('immersive', immersive));
  veyvox.present({ immersive: true, keepAwake: true });
  veyvox.useKeys(GAME_KEYS);
  return veyvox;
}
