import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { PartyShelf } from '../../party/PartyShelf';
import { CollectionScreen } from '../../routes/saved/CollectionScreen';
import { shellPageMetadata } from '../../web/page-metadata';
import { PageTitle } from '../../web/PageTitle';

export const generateMetadata = shellPageMetadata('routes.title');

/**
 * The second section: the saved Routes of this device (`EDT-6`). It is read
 * again whenever it comes into sight, so that an edit, a new name or a Route
 * saved elsewhere in the application shows.
 */
export default function CollectionRoute() {
  const [seen, setSeen] = useState(0);
  useFocusEffect(
    useCallback(() => {
      setSeen((times) => times + 1);
    }, []),
  );
  return (
    <>
      <PageTitle titleKey="routes.title" />
      <CollectionScreen
        seen={seen}
        onOpen={(routeId) => {
          router.push({ pathname: '/route/[routeId]', params: { routeId } });
        }}
        onPlan={() => {
          router.navigate('/');
        }}
        party={
          <PartyShelf
            seen={seen}
            onNew={() => {
              router.push('/party/new');
            }}
            onOpen={(token) => {
              router.push(`/i/${token}`);
            }}
          />
        }
      />
    </>
  );
}
