import { useHud } from '../store';

/** Não deixa a tela do celular apagar no meio da partida. Na chamada, quem cuida disso é o Veyvox. */
export function keepAwake(): () => void {
  let lock: WakeLockSentinel | null = null;
  let asking = false;
  const check = async () => {
    const { screen } = useHud.getState();
    const want = !document.hidden && screen !== 'loading' && screen !== 'menu' && screen !== 'setup';
    if (!want) {
      void lock?.release();
      lock = null;
      return;
    }
    if (asking || (lock && !lock.released) || !('wakeLock' in navigator)) return;
    asking = true;
    // Bateria fraca ou navegador antigo: segue sem.
    lock = await navigator.wakeLock.request('screen').catch(() => null);
    asking = false;
  };
  const run = () => void check();
  const stop = useHud.subscribe((now, before) => {
    if (now.screen !== before.screen) run();
  });
  document.addEventListener('visibilitychange', run);
  return () => {
    stop();
    document.removeEventListener('visibilitychange', run);
    void lock?.release();
  };
}

/** Sem as barras do navegador sobra bem mais tela no celular deitado. O iPhone não deixa. */
export const canFillScreen = (): boolean => document.fullscreenEnabled === true;

export function toggleFullScreen(): void {
  const done = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen({ navigationUI: 'hide' });
  done.catch(() => {});
}
