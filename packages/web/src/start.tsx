import { createRoot } from 'react-dom/client';
import { App } from './App';
import { chooseLanguage, savedLanguage } from './i18n';
import type { Veyvox } from './veyvox/veyvox';

export async function start(call: Veyvox | null): Promise<void> {
  await chooseLanguage(savedLanguage());
  createRoot(document.getElementById('root')!).render(<App call={call} />);
}
