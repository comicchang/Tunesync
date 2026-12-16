import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { App } from './App';
import { prefetchAuthStatus } from './api';
import { I18nProvider, ensureLocaleReady, readStoredLocale } from './lib/i18n';

async function bootstrap() {
  prefetchAuthStatus();
  await ensureLocaleReady(readStoredLocale());
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <I18nProvider>
        <App />
      </I18nProvider>
    </StrictMode>,
  );
}

void bootstrap();
