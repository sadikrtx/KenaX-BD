import { installEnvStorageNamespace } from './lib/envStorageBootstrap.ts';
// Install APP_ENV localStorage namespacing & [TEST] tab title guard BEFORE mounting React
installEnvStorageNamespace();

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary';
import { TestEnvironmentBanner } from './components/TestEnvironmentBanner.tsx';
import { LanguageProvider } from './context/LanguageContext';
import { ThemeProvider } from './context/ThemeContext';
import './index.css';

// Benign Firestore idle-stream console filter is installed once in index.html <head>.

const rootElement = document.getElementById('root');
if (rootElement) {
  createRoot(rootElement).render(
    <StrictMode>
      <ErrorBoundary>
        <ThemeProvider>
          <LanguageProvider>
            <TestEnvironmentBanner />
            <App />
          </LanguageProvider>
        </ThemeProvider>
      </ErrorBoundary>
    </StrictMode>
  );
}
