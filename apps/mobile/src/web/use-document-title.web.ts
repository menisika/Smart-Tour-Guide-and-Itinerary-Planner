import { useEffect } from 'react';

/**
 * Keeps the title of the browser's tab in step with a page whose name comes
 * from what it shows — a Route Page, named by its Route — once the page is in
 * the browser. The server writes the first title (`generateMetadata`); a page
 * of the sections, which stay mounted behind one another, follows its focus
 * with `PageTitle` instead.
 */
export function useDocumentTitle(title: string): void {
  useEffect(() => {
    document.title = title;
  }, [title]);
}
