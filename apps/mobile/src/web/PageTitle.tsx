import type { MessageKey } from '@promenade/i18n';

/** A phone has no title of a page: see `PageTitle.web.tsx`. */
export function PageTitle(_: { readonly titleKey?: MessageKey }) {
  return null;
}
