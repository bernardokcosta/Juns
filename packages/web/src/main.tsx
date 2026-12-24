import { createRoot } from 'react-dom/client';
// Cada arquivo traz latino, latino estendido e vietnamita; o navegador só baixa o que o texto usa.
import '@fontsource/saira-stencil-one/400.css';
import '@fontsource/barlow-semi-condensed/500.css';
import '@fontsource/barlow-semi-condensed/700.css';
import './styles.css';
import { App } from './App';
import { chooseLanguage, savedLanguage } from './i18n';

void chooseLanguage(savedLanguage()).then(() => createRoot(document.getElementById('root')!).render(<App />));
