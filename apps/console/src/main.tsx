import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { App } from './App.tsx';
import { InterfaceLanguage } from './i18n/InterfaceLanguage.tsx';

const container = document.getElementById('root');
if (!container) throw new Error('index.html has no element with the id "root".');

/**
 * `#components` opens the components page of the design system in code
 * (`S1.0-07`) in place of the console. It is loaded only when asked for.
 */
async function render(root: ReturnType<typeof createRoot>) {
  if (window.location.hash === '#components') {
    const { ComponentsPage } = await import('./ui/ComponentsPage.tsx');
    root.render(
      <StrictMode>
        <ComponentsPage />
      </StrictMode>,
    );
    return;
  }
  root.render(
    <StrictMode>
      <InterfaceLanguage>
        <App />
      </InterfaceLanguage>
    </StrictMode>,
  );
}

const root = createRoot(container);
void render(root);
window.addEventListener('hashchange', () => {
  void render(root);
});
