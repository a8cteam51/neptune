import { createRoot } from 'react-dom/client';
import type { Api } from '@shared/types';
import '@xterm/xterm/css/xterm.css';
import './styles.css';
import { App } from './App';

declare global { interface Window { app: Api } }

createRoot(document.getElementById('root')!).render(<App />);
