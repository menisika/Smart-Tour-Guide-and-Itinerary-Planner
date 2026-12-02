/**
 * The language a page states. A phone has no page: nothing was stated before
 * the application started, and there is no `lang` to keep.
 */
export function useStatedLanguage(): string | null {
  return null;
}

export function statePageLanguage(_language: string): void {
  // Nothing to state outside a browser.
}
