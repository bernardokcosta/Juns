// Cada arquivo traz latino, latino estendido e vietnamita; o navegador só baixa o que o texto usa.
import '@fontsource/saira-stencil-one/400.css';
import '@fontsource/barlow-semi-condensed/500.css';
import '@fontsource/barlow-semi-condensed/700.css';
import './styles.css';
import { insideVeyvox } from './veyvox/bridge';

async function open(): Promise<void> {
  const call = insideVeyvox() ? await (await import('./veyvox/call')).openCall() : null;
  // Só agora: ao carregar, o jogo já lê o que a pessoa tinha guardado.
  const { start } = await import('./start');
  await start(call);
}

void open();
