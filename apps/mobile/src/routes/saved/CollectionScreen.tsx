import type { RouteVersion, SavedRoute as Saved } from '@promenade/contracts';
import { useEffect, useState, type ReactNode } from 'react';
import { ScrollView, View } from 'react-native';

import { useTranslator } from '../../i18n/LocaleProvider';
import { PageColumn, ROOT_TOP } from '../../profile/PageColumn';
import { Txt } from '../../ui/base/Txt';
import { Action } from '../../ui/controls/Action';
import { Segments } from '../../ui/controls/Segments';
import { Heading } from '../../ui/layout/Heading';
import { SavedRoute } from '../../ui/lists/SavedRoute';
import { Skeleton } from '../../ui/states/Skeleton';
import { StateView } from '../../ui/states/StateView';
import { useTheme } from '../../ui/theme/theme';
import { useRouteCollection, type RouteCollection } from '../collection';
import { lineLengthMeters } from '../request/geometry';
import { distanceText, timeSpanText } from '../request/say';
import { ManageSheet } from './ManageSheet';
import { RouteLine } from './RouteLine';
import { routeTitle } from './say-version';
import { linesOfVersion } from './shown-version';
import { useTimeZones } from './time-zones';

/** A saved Route with the version it opens as: what its card draws its line from. */
interface Card {
  readonly saved: Saved;
  readonly version: RouteVersion | null;
}

type Shelf =
  | { readonly state: 'loading' }
  | { readonly state: 'failed' }
  | { readonly state: 'ready'; readonly cards: readonly Card[] };

export interface CollectionScreenProps {
  /** Opens a saved Route on its own screen. */
  readonly onOpen: (routeId: string) => void;
  /** Leads to the request, where a Route is planned. */
  readonly onPlan: () => void;
  /** Changes whenever the screen comes into sight again: the collection is read anew. */
  readonly seen?: number;
  /** The collection of this device; given by a test. */
  readonly collection?: RouteCollection | null;
  /** What stands above the saved Routes: the walks with friends (S1.11-01). */
  readonly party?: ReactNode;
}

/**
 * The personal collection (`EDT-6`; the approved screens `routes--usual`,
 * `routes--empty`, `routes--manage`): the saved Routes, the one saved last
 * first, each with its line, its times and its measures, and the mark of a
 * Route edited by hand. It is read from this device, so it opens with no
 * network (`ACC-2`). A long press on a Route gives its name and its deletion;
 * so does its own screen, for a keyboard. The Outings walked come with S1.6.
 */
export function CollectionScreen({
  onOpen,
  onPlan,
  seen = 0,
  collection,
  party = null,
}: CollectionScreenProps) {
  const ofThisDevice = useRouteCollection();
  const kept = collection === undefined ? ofThisDevice : collection;
  const translator = useTranslator();
  const { t } = translator;
  const theme = useTheme();
  const { space } = theme;
  const [segment, setSegment] = useState(0);
  const [shelf, setShelf] = useState<Shelf>({ state: 'loading' });
  const [managed, setManaged] = useState<Card | null>(null);
  const [reads, setReads] = useState(0);
  const zones = useTimeZones();

  useEffect(() => {
    if (kept === null) return undefined;
    const abort = new AbortController();
    void (async () => {
      try {
        const { routes } = await kept.collection();
        const cards = await Promise.all(
          routes.map(async (saved) => ({ saved, version: await kept.open(saved.routeId) })),
        );
        if (!abort.signal.aborted) setShelf({ state: 'ready', cards });
      } catch {
        if (!abort.signal.aborted) setShelf({ state: 'failed' });
      }
    })();
    return () => {
      abort.abort();
    };
  }, [kept, seen, reads]);

  const rename = async (card: Card, name: string | null) => {
    if (kept === null) return;
    setManaged(null);
    // The name shows at once; the server hears of it when it can (`ACC-2`).
    setShelf((held) =>
      held.state === 'ready'
        ? {
            ...held,
            cards: held.cards.map((one) =>
              one.saved.routeId === card.saved.routeId
                ? { ...one, saved: { ...one.saved, name } }
                : one,
            ),
          }
        : held,
    );
    await kept.rename(card.saved.routeId, name).catch(() => undefined);
    setReads((n) => n + 1);
  };

  const remove = async (card: Card) => {
    if (kept === null) return;
    setManaged(null);
    setShelf((held) =>
      held.state === 'ready'
        ? { ...held, cards: held.cards.filter((one) => one.saved.routeId !== card.saved.routeId) }
        : held,
    );
    await kept.remove(card.saved.routeId).catch(() => undefined);
    setReads((n) => n + 1);
  };

  let body: ReactNode;
  if (segment === 1) {
    body = (
      <StateView
        icon="walk"
        title={t('routes.walks.empty')}
        text={t('routes.walks.empty.note')}
        actions={<Action icon="plus" label={t('routes.new')} onPress={onPlan} />}
      />
    );
  } else if (kept === null || shelf.state === 'loading') {
    body = (
      <View aria-busy accessibilityLabel={t('routes.loading')}>
        <Skeleton />
      </View>
    );
  } else if (shelf.state === 'failed') {
    body = (
      <StateView
        icon="alert"
        tone="error"
        title={t('routes.failed')}
        text={t('routes.failed.note')}
        actions={
          <Action
            icon="reload"
            label={t('routes.retry')}
            onPress={() => {
              setReads((n) => n + 1);
            }}
          />
        }
      />
    );
  } else if (shelf.cards.length === 0) {
    body = (
      <StateView
        icon="bookmark"
        title={t('routes.empty.title')}
        text={t('routes.empty.note')}
        actions={<Action icon="plus" label={t('routes.new')} onPress={onPlan} />}
      />
    );
  } else {
    body = (
      <View style={{ gap: space[10] }}>
        <View role="list" aria-label={t('routes.segment.saved')} style={{ gap: space[10] }}>
          {shelf.cards.map((card) => {
            const summary = card.saved.currentVersion;
            const lines = card.version === null ? [] : linesOfVersion(card.version);
            const meters = lines.reduce((sum, line) => sum + lineLengthMeters(line), 0);
            const zone = zones.of(summary.cityId);
            return (
              <View role="listitem" key={card.saved.routeId}>
                <SavedRoute
                  map={<RouteLine lines={lines} />}
                  title={routeTitle(t, card.saved.name, summary)}
                  times={timeSpanText(translator.locale, summary.startAt, summary.finishAt, zone)}
                  facts={t('options.facts', {
                    places: t('options.places', { count: summary.placeCount }),
                    distance: distanceText(translator, meters),
                  })}
                  {...(summary.origin === 'edited' ? { note: t('routes.edited') } : {})}
                  onPress={() => {
                    onOpen(card.saved.routeId);
                  }}
                  onLongPress={() => {
                    setManaged(card);
                  }}
                />
              </View>
            );
          })}
        </View>
        <Txt type="caption" tone="ink2">
          {t('routes.where')}
        </Txt>
      </View>
    );
  }

  return (
    <PageColumn>
      <ScrollView
        contentContainerStyle={{
          paddingHorizontal: theme.system === 'android' ? space[16] : space[20],
          paddingBottom: space[24],
        }}
      >
        <View style={{ height: theme.system === 'web' ? space[24] : ROOT_TOP }} />
        <View role="main" aria-label={t('routes.title')} style={{ gap: space[12] }}>
          <Heading title={t('routes.title')} />
          {party}
          <Segments
            name={t('routes.segments')}
            items={[{ label: t('routes.segment.saved') }, { label: t('routes.segment.walks') }]}
            chosen={segment}
            onChoose={setSegment}
          />
          {body}
        </View>
      </ScrollView>
      {managed === null ? null : (
        <ManageSheet
          name={managed.saved.name}
          shownName={routeTitle(t, null, managed.saved.currentVersion)}
          onRename={(name) => void rename(managed, name)}
          onDelete={() => void remove(managed)}
          onClose={() => {
            setManaged(null);
          }}
        />
      )}
    </PageColumn>
  );
}
