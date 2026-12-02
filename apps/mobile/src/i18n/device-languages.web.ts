/**
 * The languages of the browser, most wanted first. On the server there is no
 * browser to ask: the request's `Accept-Language` stands in for it
 * (`request-language.ts`).
 */
export function deviceLanguages(): readonly string[] {
  if (typeof navigator === 'undefined') return [];
  return navigator.languages.length > 0 ? navigator.languages : [navigator.language];
}
