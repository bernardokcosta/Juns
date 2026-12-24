import { createRoot } from 'react-dom/client';
import { App } from './App';
import { chooseLanguage, savedLanguage } from './i18n';
import type { Call } from './veyvox/call';

export async function start(call: Call | null): Promise<void> {
  await chooseLanguage(savedLanguage());
  createRoot(document.getElementById('root')!).render(<App call={call} />);
}
