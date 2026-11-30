import { Button, Input } from '../components/controls.tsx';
import { Statement } from '../components/forms.tsx';
import { Gate } from '../components/Gate.tsx';
import { Block, Pane, Sample, Split } from '../components/layout.tsx';
import { MapPane, MapTools, WorkMap } from '../components/map.tsx';
import { Disc, KindTile, Tag } from '../components/marks.tsx';
import { Diff, Fortnight, Notice, PairOfRecords, Timeline, Tree } from '../components/records.tsx';
import { at, data, day, extract, kindName, passageOf, wordsOf } from './data.tsx';
import type { Specimen } from './specimen.ts';

/** A change and its history, the map of the work on a Place, the gate, opening hours. */

export const consoleChanges: Specimen = {
  id: 'console-changes',
  render: ({ lang }) => {
    const c = wordsOf(lang);
    // The two names of one Place of the reference Outing stand for an old value and a new one.
    const stop = at(data.stops, 8);
    const date = day(extract, lang);
    const kind = [{ label: c.kind, value: kindName(c, stop.kind) }];
    return (
      <Sample flush>
        <Split columns="minmax(0, 1fr) 400px 440px">
          <Pane title={c.name} level={3}>
            <Diff
              old={stop.name.ru}
              next={stop.name.en}
              oldNote={c.inBase}
              nextNote={c.sourceNames.wikidata}
              say={{ old: c.was, next: c.proposed }}
            />
            <Block>
              <Notice is="info" lead={c.canUndo} rest={c.canUndoRest} />
            </Block>
          </Pane>
          <Pane title={c.placeHistory} note={c.placeHistoryNote} quiet level={3}>
            <Timeline
              entries={[
                {
                  at: date,
                  dateTime: extract,
                  title: c.proposedChange,
                  by: c.sourceNames.wikidata,
                  note: c.waitCurator,
                  is: 'now',
                  tools: <Button label={c.undoChange} icon="undo" />,
                },
                {
                  at: date,
                  dateTime: extract,
                  title: c.placeCreated,
                  by: c.firstGathering,
                  note: c.snapshotOf(date),
                },
              ]}
            />
          </Pane>
          <Pane title={c.twoRecords} level={3}>
            <PairOfRecords
              sides={[
                { kicker: c.recordA, title: stop.name.ru, rows: kind },
                { kicker: c.recordB, title: stop.name.en, rows: kind },
              ]}
              between={c.differs}
              tools={
                <>
                  <Button label={c.samePlace} icon="merge" />
                  <Button label={c.differentPlace} />
                </>
              }
            />
          </Pane>
        </Split>
      </Sample>
    );
  },
};

/** The size of the map pane, as the design draws it. */
const MAP = { width: 960, height: 460 } as const;
/** The radius in which a Story starts, in metres: a sample of the form. */
const TRIGGER_METRES = 35;

export const consoleMap: Specimen = {
  id: 'console-map',
  render: ({ lang }) => {
    const c = wordsOf(lang);
    const stops = data.stops.slice(1, 6);
    /*
     * The console has no geometry of the map yet (the live map is a work
     * package of its own), so the marks stand where the design draws them,
     * on a ground in the map's colours, not at the Places' coordinates.
     */
    const boundary: [number, number][] = [
      [293, 64],
      [672, 64],
      [672, 391],
      [293, 391],
    ];
    const spots = [
      { x: 327, y: 355 },
      { x: 405, y: 347 },
      { x: 448, y: 325 },
      { x: 613, y: 100 },
      { x: 637, y: 197 },
    ];
    const first = at(spots, 0);
    return (
      <Sample flush>
        <Split columns="960px minmax(0, 1fr)">
          <MapPane
            tools={
              <MapTools
                groups={[
                  [
                    { icon: 'boundary', name: c.toolBoundary, on: true },
                    { icon: 'door', name: c.toolEntrance, on: false },
                    { icon: 'radius', name: c.toolRadius, on: false },
                  ],
                  [
                    { icon: 'plus', name: c.zoomIn },
                    { icon: 'minus', name: c.zoomOut },
                  ],
                ]}
              />
            }
            legend={[
              { mark: 'edge', label: c.legendBoundary(boundary.length) },
              { mark: 'entrance', label: c.legendEntrances(1) },
              { mark: 'place', label: c.legendNested(stops.length) },
              { mark: 'radius', label: c.legendRadius(TRIGGER_METRES) },
            ]}
            credit={c.osm}
          >
            <WorkMap
              label={c.navPlacesList}
              width={MAP.width}
              height={MAP.height}
              boundary={boundary}
              entrances={[{ x: first.x + 10, y: first.y + 20 }]}
              places={stops.map((stop, i) => ({
                ...at(spots, i),
                n: stop.order,
                ...(i === 0 ? { is: 'chosen' as const } : i === 4 ? { is: 'off' as const } : {}),
              }))}
              radius={{ ...first, r: 53 }}
            />
          </MapPane>
          <Pane title={c.nested} top level={3}>
            <Tree
              root={{
                lead: <KindTile kind="park" />,
                name: c.territory,
                note: c.legendNested(stops.length),
              }}
              items={stops.slice(0, 4).map((stop) => ({
                lead: <Disc n={stop.order} is="off" />,
                name: stop.name[lang],
                note: stop.built[lang],
                ...(stop.order === 2
                  ? { tags: <Tag label={c.sensitive.religion} is="warn" /> }
                  : {}),
              }))}
            />
          </Pane>
        </Split>
      </Sample>
    );
  },
};

export const consoleGate: Specimen = {
  id: 'console-gate',
  render: ({ lang }) => {
    const c = wordsOf(lang);
    return (
      <Gate
        brand={c.brand}
        word={c.console}
        title={c.signInTitle}
        text={c.signInNote}
        note={c.signInFoot}
        level={3}
        landmark={false}
      >
        <Input name={c.email} hint={c.emailHint} icon="mail" type="email" />
        <Button label={c.getCode} kind="main" />
        <Button label={c.withApple} />
        <Button label={c.withGoogle} />
      </Gate>
    );
  },
};

const DAY_MS = 86_400_000;
/** A sample of the form of opening hours: from ten to seven, closed on Mondays. */
const OPEN: readonly (readonly [number, number])[] = [[600, 1140]];
const MONDAY = 1;
/** Which of the fourteen days is today, and which nobody knows: samples of a state. */
const TODAY = 3;
const UNKNOWN = 13;

const hhmm = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

export const consoleHours: Specimen = {
  id: 'console-hours',
  render: ({ lang }) => {
    const c = wordsOf(lang);
    const passage = passageOf(lang);
    const start = Date.parse(`${extract}T00:00:00Z`);
    const days = Array.from({ length: 14 }, (_, i) => {
      const date = new Date(start + i * DAY_MS);
      const label = `${at(c.weekdays, date.getUTCDay())} ${String(date.getUTCDate())}`;
      if (date.getUTCDay() === MONDAY)
        return { label, note: c.placeStatus.closed_temporarily, is: 'off' as const };
      if (i === UNKNOWN) return { label, note: c.hoursUnknownShort, is: 'unknown' as const };
      return {
        label,
        open: OPEN,
        note: OPEN.map(([from, to]) => `${hhmm(from)}–${hhmm(to)}`).join(', '),
        ...(i === TODAY ? { is: 'today' as const } : {}),
      };
    });
    const { source } = passage;
    return (
      <Sample flush>
        <Split columns="minmax(0, 1fr) 520px">
          <Pane title={c.resolved} note={c.resolvedNote(day(extract, lang), 14)} level={3}>
            <Fortnight name={c.resolved} days={days} />
          </Pane>
          <Pane title={c.statement} level={3}>
            <Statement
              quote={at(passage.sentences, 0).text}
              rows={[
                { label: c.source, value: `${source.work}, ${source.article}` },
                {
                  label: c.revisionWord,
                  value: `${day(source.revision_date, lang)} · ${c.number(source.revision)}`,
                },
                { label: c.licence, value: source.licence },
              ]}
            />
          </Pane>
        </Split>
      </Sample>
    );
  },
};
