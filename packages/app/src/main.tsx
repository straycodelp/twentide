import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { I18nProvider } from './i18n/index.ts';
import './theme/fonts.ts';
import './styles.css';
import { AppearanceProvider, loadAppearance } from './theme/appearance.tsx';

const root = document.getElementById('root');
if (!root) throw new Error('no #root element');
createRoot(root).render(
  <StrictMode>
    <AppearanceProvider initial={loadAppearance()}>
      <I18nProvider>
        <App />
      </I18nProvider>
    </AppearanceProvider>
  </StrictMode>,
);
