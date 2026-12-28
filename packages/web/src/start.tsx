import { createRoot } from 'react-dom/client';
import { App } from './App';
import { chooseLanguage, savedLanguage } from './i18n';
import type { Bridge } from './veyvox/bridge';

export async function start(call: Bridge | null): Promise<void> {
  await chooseLanguage(savedLanguage());
  createRoot(document.getElementById('root')!).render(<App call={call} />);
}
