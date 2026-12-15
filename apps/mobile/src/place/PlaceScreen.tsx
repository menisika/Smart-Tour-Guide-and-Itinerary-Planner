import type {
  KnowledgeFact,
  KnowledgeSource,
  PlaceKnowledge,
  PlaceStory,
} from '@promenade/contracts';
import { supportedLocales, translate } from '@promenade/i18n';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Image, Linking, ScrollView, View } from 'react-native';

import { knowledgeApi, type KnowledgeApi } from '../api/knowledge';
import { useInterfaceLanguage } from '../i18n/InterfaceLanguage';
import { useTranslator, type Translator } from '../i18n/LocaleProvider';
import { useWide } from '../routes/request/layout';
import { Icon } from '../ui/base/Icon';
import { Touch } from '../ui/base/Touch';
import { Txt } from '../ui/base/Txt';
import { Action } from '../ui/controls/Action';
import { Bar } from '../ui/layout/Bar';
import { FILL, weight } from '../ui/layout/face';
import { Over } from '../ui/layout/Over';
import { kindIcon } from '../ui/route/Thumb';
import { Skeleton } from '../ui/states/Skeleton';
import { StateView } from '../ui/states/StateView';
import { Source } from '../ui/story/guide-source';
import { useTheme } from '../ui/theme/theme';
import { WebNav } from '../ui/web/WebNav';
import { WebPanel } from '../ui/web/Panel';
import { PANEL_COLUMN } from '../routes/request/layout';
import { namedPageTitle } from '../web/page-metadata';
import { StoryPlayer } from './StoryPlayer';
import { useDocumentTitle } from '../web/use-document-title';

/** The head photograph on a phone: a share of the width, with a ceiling (rule 3.4). */
const HEAD = { ratio: 4 / 3, most: 340 } as const;
/** The side of the sign of a kind where a Place has no photograph. */
const KIND_SIGN = 56;
const FOOTNOTE_RULE = 56;

type Shown =
  | { readonly state: 'loading' }
  | { readonly state: 'shown'; readonly place: PlaceKnowledge }
  | { readonly state: 'unknown' }
  | { readonly state: 'offline' }
  | { readonly state: 'failed' };

/** What a tap on a sentence or a fact opens: what it says, and the sources behind it (`KNW-16`). */
interface Opened {
  readonly quote: string;
  readonly lang: string | undefined;
  readonly sources: readonly KnowledgeSource[];
}

export interface PlaceScreenProps {
  readonly placeId: string;
  /** Leaves the screen: back where it was opened from. */
  readonly onBack: () => void;
  /** Leads to the application's own start, from the public web. */
  readonly onStart?: () => void;
  /** Given by a test. */
  readonly api?: KnowledgeApi;
}

/** The name of a Place in a language, or in the first it has. */
function nameIn(place: PlaceKnowledge, locale: string): { name: string; lang: string } {
  const own =
    place.names.find((one) => one.locale === locale) ??
    place.names.find((one) => supportedLocales.some((supported) => supported === one.locale)) ??
    place.names[0];
  return { name: own?.name ?? '', lang: own?.locale ?? locale };
}

/** The Story in the language of the interface, or the one there is (`KNW-20`). */
function storyIn(place: PlaceKnowledge, locale: string): PlaceStory | null {
  return place.stories.find((one) => one.language === locale) ?? place.stories[0] ?? null;
}

/** A fact said in a language, or in the one it has. */
function statementIn(fact: KnowledgeFact, locale: string): { text: string; lang: string } {
  const own = fact.statements.find((one) => one.locale === locale) ?? fact.statements[0];
  return { text: own?.text ?? '', lang: own?.locale ?? locale };
}

/**
 * The facts a reader is shown: those said in the reader's language, where
 * there are enough of them, else every fact in the language it has.
 */
function factsIn(facts: readonly KnowledgeFact[], locale: string): readonly KnowledgeFact[] {
  const own = facts.filter((fact) => fact.statements.some((one) => one.locale === locale));
  return own.length >= 3 ? own : facts;
}

/** "Wikipedia, article “…”" or "Wikidata, item “…”". */
function workOf(t: Translator['t'], source: KnowledgeSource): string {
  return t(source.kind === 'wikipedia' ? 'place.source.wikipedia' : 'place.source.wikidata', {
    title: source.title,
  });
}

function dayText(translator: Translator, day: string): string {
  return translator.date(Date.parse(`${day}T12:00:00Z`), 'UTC', 'medium');
}

/** The host of an address, as the way to it is named. */
function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/**
 * The screen of a Place and its Story (S1.11-01; `KNW-15…17`; the approved
 * drawings `place`, `story`, `sentence` of D-03 and `web-story` of D-04):
 * its photograph with its author and licence, its name, and its Story as the
 * guide tells it — each factual sentence one tap from its source, the work,
 * its revision and its licence (`sentence`), and the mark that the Story was
 * written automatically and is not yet verified. A Place with no Story yet
 * shows what is known of it, each fact one tap from its source: nothing is
 * missing.
 *
 * On a phone the photograph heads the page; at desk width the page is a
 * panel at the left and the photograph takes the rest of the window. The
 * player of the Narration (S1.11-01, Part 4) takes its place under the text.
 */
export function PlaceScreen({ placeId, onBack, onStart, api = knowledgeApi }: PlaceScreenProps) {
  const translator = useTranslator();
  const { t } = translator;
  const theme = useTheme();
  const { space } = theme;
  const web = theme.system === 'web';
  const wide = useWide() && web;
  const language = useInterfaceLanguage();
  const [shown, setShown] = useState<Shown>({ state: 'loading' });
  const [asked, setAsked] = useState(0);
  const [opened, setOpened] = useState<Opened | null>(null);

  useEffect(() => {
    const abort = new AbortController();
    void api.place(placeId, abort.signal).then((answer) => {
      if (abort.signal.aborted) return;
      if (answer.kind === 'ok') setShown({ state: 'shown', place: answer.data });
      else if (answer.kind === 'unreachable') setShown({ state: 'offline' });
      else if (answer.code === 'knowledge.place-unknown' || answer.code === 'request.invalid') {
        setShown({ state: 'unknown' });
      } else setShown({ state: 'failed' });
    });
    return () => {
      abort.abort();
    };
  }, [api, placeId, asked]);

  const place = shown.state === 'shown' ? shown.place : null;
  const title =
    place === null
      ? t(
          shown.state === 'unknown'
            ? 'place.unknown'
            : shown.state === 'offline'
              ? 'place.offline'
              : shown.state === 'failed'
                ? 'place.failed'
                : 'place.loading',
        )
      : nameIn(place, translator.locale).name;

  const other = language.languages.find((one) => one.code !== language.locale);
  const nav = web ? (
    <View style={{ position: 'absolute', top: space[12], right: space[12] }}>
      <WebNav
        name={t('app.name')}
        languages={{
          current: t('language.short'),
          other: other === undefined ? '' : translate(other.code, 'language.short'),
        }}
        action={t('routes.page.toApp')}
        {...(other === undefined
          ? {}
          : {
              onLanguage: () => {
                language.choose(other.code);
              },
            })}
        {...(onStart === undefined ? {} : { onAction: onStart })}
      />
    </View>
  ) : null;
  const bar = <Bar lead="back" leadLabel={t('options.back')} onLead={onBack} overPhoto />;

  let content: ReactNode;
  if (place !== null) {
    content = <PlaceBody place={place} onOpen={setOpened} headPhoto={!wide} />;
  } else if (shown.state === 'loading') {
    content = (
      <View aria-busy style={{ paddingTop: space[24] }}>
        <StateView icon="pin" title={t('place.loading')}>
          <Skeleton />
        </StateView>
      </View>
    );
  } else {
    const [icon, heading, note] =
      shown.state === 'unknown'
        ? (['link', 'place.unknown', 'place.unknown.note'] as const)
        : shown.state === 'offline'
          ? (['noNetwork', 'place.offline', 'place.offline.note'] as const)
          : (['alert', 'place.failed', 'place.failed.note'] as const);
    content = (
      <View style={{ paddingTop: space[24] }}>
        <StateView
          icon={icon}
          title={t(heading)}
          text={t(note)}
          {...(shown.state === 'failed' ? { tone: 'error' as const } : {})}
          actions={
            shown.state === 'unknown' ? (
              <Action icon="backIos" label={t('options.back')} onPress={onBack} />
            ) : (
              <Action
                icon="reload"
                label={t('routes.retry')}
                onPress={() => {
                  setShown({ state: 'loading' });
                  setAsked((held) => held + 1);
                }}
              />
            )
          }
        />
      </View>
    );
  }

  const over =
    opened === null ? null : (
      <SourceSheet
        opened={opened}
        onClose={() => {
          setOpened(null);
        }}
      />
    );

  const page = wide ? (
    <View style={{ flex: 1, backgroundColor: theme.color.mGround }}>
      <View style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: PANEL_COLUMN }}>
        {place === null ? null : <Photograph place={place} fill />}
        {nav}
      </View>
      <View style={{ position: 'absolute', top: 0, left: 0, bottom: 0, width: PANEL_COLUMN }}>
        <WebPanel hug={place === null}>
          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={{ paddingBottom: space[24] }}
            showsVerticalScrollIndicator={false}
          >
            <View style={{ paddingTop: space[4] }}>
              <Touch
                accessibilityRole="button"
                accessibilityLabel={t('options.back')}
                onPress={onBack}
                style={{
                  alignSelf: 'flex-start',
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: space[4],
                  minHeight: theme.size.control,
                  paddingRight: space[8],
                }}
              >
                <Icon name="backIos" tone="accentInk" size={theme.size.iconS} />
                <Txt type="labelStrong" tone="accentInk">
                  {t('options.back')}
                </Txt>
              </Touch>
            </View>
            {content}
          </ScrollView>
        </WebPanel>
      </View>
      {over}
    </View>
  ) : (
    <View style={{ flex: 1, backgroundColor: theme.color.surface }}>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingBottom: space[32] }}
        showsVerticalScrollIndicator={false}
      >
        {place === null ? <View style={{ height: 96 }} /> : null}
        {content}
      </ScrollView>
      {bar}
      {nav}
      {over}
    </View>
  );

  return (
    <>
      <DocumentTitle title={namedPageTitle(t, title)} />
      <View role="main" aria-label={title} style={{ flex: 1 }}>
        {page}
      </View>
    </>
  );
}

/** The photograph of a Place with its author and licence, which leads to its page (`KNW-17`, `NFR-19`). */
function Photograph({
  place,
  fill = false,
}: {
  readonly place: PlaceKnowledge;
  readonly fill?: boolean;
}) {
  const translator = useTranslator();
  const { t } = translator;
  const theme = useTheme();
  const { space } = theme;
  const { photo } = place;
  const frame = fill
    ? FILL
    : {
        width: '100%' as const,
        aspectRatio: HEAD.ratio,
        maxHeight: HEAD.most,
      };
  if (photo === null) {
    // A Place with no photograph shows the sign of its kind, never an empty square.
    return (
      <View
        style={[
          frame,
          { backgroundColor: theme.color.mGround, alignItems: 'center', justifyContent: 'center' },
        ]}
      >
        <Icon name={kindIcon(place.kindId)} tone="ink2" size={KIND_SIGN} />
      </View>
    );
  }
  const credit = t('routes.page.photo', { author: photo.author, licence: photo.licence });
  return (
    <View style={[frame, { backgroundColor: theme.color.mGround, overflow: 'hidden' }]}>
      <Image
        source={{ uri: photo.largeUrl }}
        resizeMode="cover"
        alt=""
        aria-hidden
        style={[FILL, { width: '100%', height: '100%' }]}
      />
      <Touch
        accessibilityRole="link"
        accessibilityLabel={`${credit}. ${t('place.photo.open')}`}
        onPress={() => {
          Linking.openURL(photo.sourcePage).catch(() => undefined);
        }}
        style={{
          position: 'absolute',
          right: space[8],
          bottom: space[8],
          maxWidth: '92%',
          minHeight: theme.size.control,
          justifyContent: 'flex-end',
        }}
      >
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: space[4],
            paddingVertical: space[2],
            paddingHorizontal: space[6],
            borderRadius: theme.radius.xs,
            backgroundColor: theme.color.photoScrim,
          }}
        >
          <Icon name="camera" tone="onPhoto" size={12} />
          <Txt type="micro" tone="onPhoto" numberOfLines={1} style={weight(500)}>
            {credit}
          </Txt>
        </View>
      </Touch>
    </View>
  );
}

/** The page of a Place: its head, its name, its Story or what is known of it, and its sources. */
function PlaceBody({
  place,
  headPhoto,
  onOpen,
}: {
  readonly place: PlaceKnowledge;
  readonly headPhoto: boolean;
  readonly onOpen: (opened: Opened) => void;
}) {
  const translator = useTranslator();
  const { t } = translator;
  const theme = useTheme();
  const { space } = theme;
  const locale = translator.locale;
  const { name, lang } = nameIn(place, locale);
  const story = storyIn(place, locale);
  // The sentence the voice speaks, marked in the text (`OUT-7`).
  const [speaking, setSpeaking] = useState<number | null>(null);
  const hear = useCallback((sentence: number | null) => {
    setSpeaking(sentence);
  }, []);
  const facts = useMemo(() => new Map(place.facts.map((fact) => [fact.factId, fact])), [place]);
  const sources = useMemo(
    () => new Map(place.sources.map((source) => [source.sourceId, source])),
    [place],
  );

  // The sources cited, numbered in the order they are first cited: the marks of the footnotes.
  const cited: KnowledgeSource[] = [];
  const sourcesOf = (factIds: readonly string[]): KnowledgeSource[] => {
    const found = factIds.flatMap((factId) => {
      const fact = facts.get(factId);
      const source = fact === undefined ? undefined : sources.get(fact.sourceId);
      return source === undefined ? [] : [source];
    });
    return [...new Map(found.map((one) => [one.sourceId, one])).values()];
  };
  const markOf = (source: KnowledgeSource): number => {
    const at = cited.findIndex((one) => one.sourceId === source.sourceId);
    if (at >= 0) return at + 1;
    cited.push(source);
    return cited.length;
  };
  const marks = (list: readonly KnowledgeSource[]) =>
    list.map((source) => superscript(markOf(source))).join(' ');

  const pad = { paddingHorizontal: space[20] };
  let told: ReactNode;
  if (story !== null) {
    told = (
      <View style={[pad, { marginTop: space[12] }]}>
        {story.narration === null ? null : (
          <View style={{ marginBottom: space[12] }}>
            <StoryPlayer narration={story.narration} onSentence={hear} />
          </View>
        )}
        <Txt type="guideBody" lang={story.language} accessibilityLabel={undefined}>
          {story.sentences.map((sentence, index) => {
            const behind = sourcesOf(sentence.factIds);
            const gap = index === 0 ? '' : ' ';
            const spoken =
              speaking === index
                ? { backgroundColor: theme.color.accent, color: theme.color.onAccent }
                : null;
            if (behind.length === 0) {
              return (
                <Txt key={index} type="guideBody" tone="ink2">
                  {gap}
                  <Txt type="guideBody" tone="ink2" style={spoken}>
                    {sentence.text}
                  </Txt>
                </Txt>
              );
            }
            const mark = marks(behind);
            return (
              <Txt key={index} type="guideBody">
                {gap}
                <Txt
                  type="guideBody"
                  style={spoken}
                  role="link"
                  accessibilityHint={t('place.sentence.hint')}
                  onPress={() => {
                    onOpen({ quote: sentence.text, lang: story.language, sources: behind });
                  }}
                >
                  {sentence.text}
                </Txt>
                <Txt type="caption" tone="accentInk" aria-hidden>
                  {mark}
                </Txt>
              </Txt>
            );
          })}
        </Txt>
      </View>
    );
  } else {
    told = (
      <View style={[pad, { marginTop: space[16] }]}>
        <Txt type="labelStrong" role="heading" aria-level={2}>
          {t('place.facts')}
        </Txt>
        <View role="list" style={{ marginTop: space[4] }}>
          {factsIn(place.facts, locale).map((fact) => {
            const said = statementIn(fact, locale);
            const behind = sourcesOf([fact.factId]);
            const mark = marks(behind);
            return (
              <View key={fact.factId} role="listitem">
                <Touch
                  accessibilityRole="link"
                  accessibilityHint={t('place.fact.hint')}
                  onPress={() => {
                    onOpen({ quote: said.text, lang: said.lang, sources: behind });
                  }}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: space[8],
                    minHeight: theme.size.control,
                    paddingVertical: space[6],
                    boxShadow: `inset 0 -0.5px 0 ${theme.color.rule}`,
                  }}
                >
                  <Txt type="guideNote" lang={said.lang} style={{ flex: 1, minWidth: 0 }}>
                    {said.text}
                    <Txt type="caption" tone="accentInk" aria-hidden>
                      {mark}
                    </Txt>
                  </Txt>
                </Touch>
              </View>
            );
          })}
        </View>
      </View>
    );
  }

  return (
    <View>
      {headPhoto ? <Photograph place={place} /> : null}
      <View style={[pad, { marginTop: space[12] }]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[4] }}>
          <Icon name={kindIcon(place.kindId)} size={15} tone="accentInk" />
          {place.since === null ? null : (
            <Txt
              type="label"
              tone="ink2"
              style={weight(500)}
              accessibilityLabel={t('place.since', { year: place.since })}
            >
              {String(place.since)}
            </Txt>
          )}
        </View>
        <Txt
          type="guideTitle"
          role="heading"
          aria-level={1}
          lang={lang}
          style={{ marginTop: space[2] }}
        >
          {name}
        </Txt>
      </View>
      {told}
      {cited.length === 0 ? null : (
        <View style={[pad, { marginTop: space[12] }]}>
          <View
            aria-hidden
            style={{ width: FOOTNOTE_RULE, height: 1, backgroundColor: theme.color.ink3 }}
          />
          <View
            role="list"
            aria-label={t('place.sources')}
            style={{ marginTop: space[6], gap: space[4] }}
          >
            {cited.map((source, index) => (
              <View key={source.sourceId} role="listitem">
                <Txt type="guideNote" tone="ink2">
                  <Txt type="caption" tone="accentInk">
                    {superscript(index + 1)}
                  </Txt>{' '}
                  {t('place.footnote', {
                    work: workOf(t, source),
                    date: dayText(translator, source.revisedOn ?? source.retrievedOn),
                    licence: source.licence,
                  })}
                </Txt>
              </View>
            ))}
          </View>
        </View>
      )}
      {story === null ? null : (
        <View
          style={[
            pad,
            { flexDirection: 'row', alignItems: 'center', gap: space[4], marginTop: space[8] },
          ]}
        >
          <Icon name={story.verified ? 'shield' : 'info'} size={14} tone="ink2" />
          <Txt type="micro" tone="ink2" style={[weight(500), { flexShrink: 1 }]}>
            {t(story.verified ? 'place.story.verified' : 'place.story.made')}
          </Txt>
        </View>
      )}
    </View>
  );
}

const SUPERSCRIPT_DIGITS = ['⁰', '¹', '²', '³', '⁴', '⁵', '⁶', '⁷', '⁸', '⁹'];

function superscript(value: number): string {
  return Array.from(String(value), (digit) => digit)
    .map((digit) => SUPERSCRIPT_DIGITS[Number(digit)] ?? digit)
    .join('');
}

/** Where a sentence or a fact comes from, one tap away (`sentence`; `KNW-16`). */
function SourceSheet({
  opened,
  onClose,
}: {
  readonly opened: Opened;
  readonly onClose: () => void;
}) {
  const translator = useTranslator();
  const { t } = translator;
  const { space } = useTheme();
  const rows = opened.sources.flatMap((source) => [
    { term: t('place.source.work'), value: workOf(t, source) },
    source.revision === null || source.revisedOn === null
      ? {
          term: t('place.source.read'),
          value: dayText(translator, source.retrievedOn),
        }
      : {
          term: t('place.source.version'),
          value: t('place.source.revision', {
            date: dayText(translator, source.revisedOn),
            revision: source.revision,
          }),
        },
    { term: t('place.source.licence'), value: source.licence },
  ]);
  return (
    <Over
      label={t('place.source.title')}
      title={t('place.source.title')}
      closeLabel={t('routes.close')}
      onClose={onClose}
    >
      <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={{ gap: space[16] }}>
        <Source
          quote={opened.quote}
          {...(opened.lang === undefined ? {} : { lang: opened.lang })}
          rows={rows}
          actions={opened.sources.map((source) => (
            <Action
              key={source.sourceId}
              kind="second"
              icon="external"
              label={t('place.source.open')}
              value={hostOf(source.url)}
              onPress={() => {
                Linking.openURL(source.url).catch(() => undefined);
              }}
            />
          ))}
        />
      </ScrollView>
    </Over>
  );
}

/** The title of the browser's tab, as a part of the tree: a hook may not follow the early states. */
function DocumentTitle({ title }: { readonly title: string }) {
  useDocumentTitle(title);
  return null;
}
