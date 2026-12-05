import type { MessageKey } from '@promenade/i18n';
import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';

import { useTranslator } from '../i18n/LocaleProvider';
import { pageTitle } from './page-metadata';

/**
 * Keeps the title of the browser's tab in step with the page in front and
 * the language of the interface. The server writes the title of the page it
 * serves (`shellPageMetadata`); a move to another page inside the application
 * and a change of the language are no requests, so the tab kept the title of
 * the first page, in the language of the browser. A tab of the application
 * stays mounted behind the one in front, so the title follows the focus.
 */
export function PageTitle({ titleKey }: { readonly titleKey?: MessageKey }) {
  const { t } = useTranslator();
  const title = pageTitle(t, titleKey);
  useFocusEffect(
    useCallback(() => {
      document.title = title;
    }, [title]),
  );
  return null;
}
