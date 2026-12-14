import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { OptionsProvider } from './app/OptionsProvider';
import { StoreProvider } from './app/StoreProvider';
import { App } from './ui/App';
import './ui/app.css';
import './ui/standalone.css';

const root = document.getElementById('root');
if (!root) throw new Error('#root element missing');
createRoot(root).render(
  <StrictMode>
    <OptionsProvider>
      <StoreProvider>
        <App />
      </StoreProvider>
    </OptionsProvider>
  </StrictMode>,
);
