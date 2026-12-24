import { createRoot } from 'react-dom/client';
import '@fontsource/saira-stencil-one/latin-400.css';
import '@fontsource/barlow-semi-condensed/latin-500.css';
import '@fontsource/barlow-semi-condensed/latin-700.css';
import './styles.css';
import { App } from './App';

createRoot(document.getElementById('root')!).render(<App />);
