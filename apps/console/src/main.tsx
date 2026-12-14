import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { App } from './App.tsx';
import { InterfaceLanguage } from './i18n/InterfaceLanguage.tsx';
import { firebaseConfiguration } from './session/firebase-config.ts';
import { firebaseIdentity } from './session/firebase-sdk.ts';
import './ui/styles/fonts.css';
import './ui/tokens.generated.css';
import './ui/styles/console.css';

/** The identity of the console's people: Firebase, as the build names it, or none. */
const identity = () => {
  const configuration = firebaseConfiguration();
  return configuration === null ? Promise.resolve(null) : firebaseIdentity(configuration);
};

/**
 * The theme of the console follows the system's: the tokens are chosen by the
 * `data-theme` of the page, which also sets its `color-scheme`, so that the
 * scrollbars and the browser's own controls follow it too.
 */
const dark = window.matchMedia('(prefers-color-scheme: dark)');
const followTheme = () => {
  document.documentElement.dataset['theme'] = dark.matches ? 'dark' : 'light';
};
followTheme();
dark.addEventListener('change', followTheme);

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
        <App identity={identity} />
      </InterfaceLanguage>
    </StrictMode>,
  );
}

const root = createRoot(container);
void render(root);
window.addEventListener('hashchange', () => {
  void render(root);
});
