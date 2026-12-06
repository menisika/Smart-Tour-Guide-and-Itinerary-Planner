import { useEffect } from 'react';

import { useTheme } from '../ui/theme/theme';

/**
 * Tells the browser whether the page is light or dark (`color-scheme`), so
 * that what the browser draws itself — the scrollbars, the controls of a
 * form — is drawn in the same scheme. Without it, a dark page scrolled with
 * a white bar. It follows the theme the page is drawn in, which a browser
 * learns right after it takes the page over.
 */
export function PageScheme() {
  const { scheme } = useTheme();
  useEffect(() => {
    document.documentElement.style.colorScheme = scheme === 'dark' ? 'dark' : 'light';
  }, [scheme]);
  return null;
}
