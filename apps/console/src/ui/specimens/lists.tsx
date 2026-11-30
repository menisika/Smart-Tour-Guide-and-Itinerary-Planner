import { Button } from '../components/controls.tsx';
import { Details } from '../components/forms.tsx';
import { Block, Centred, Pane, Quiet, Sample, Split, State } from '../components/layout.tsx';
import { Disc, KindTile, Mark, Tag } from '../components/marks.tsx';
import { List, ListItem } from '../components/records.tsx';
import { Filters, NameCell, Num, Skeleton, Table } from '../components/tables.tsx';
import { at, data, kindName, wordsOf } from './data.tsx';
import type { Specimen } from './specimen.ts';

/** A table with its filters, and panes: a list and what is chosen in it. */

export const consoleTable: Specimen = {
  id: 'console-table',
  render: ({ lang }) => {
    const c = wordsOf(lang);
    const stops = data.stops.slice(0, 7);
    // The second row is chosen and the sixth is off: samples of a state.
    const chosen = 1;
    const off = 5;
    return (
      <Sample flush>
        <Filters
          name={c.filter}
          search={{ name: c.findPlace, hint: c.findPlace }}
          chips={[
            { label: c.all, on: true, count: stops.length },
            { label: c.sensitiveOnly, on: false, count: 1 },
            { label: c.withCorrections, on: false, count: 1 },
          ]}
          summary={c.queueOrder}
        />
        <Table
          name={c.navPlacesList}
          columns={[
            { label: c.numberSign, sort: 'ascending', width: '72px' },
            { label: c.place, sort: 'none' },
            { label: c.kind, width: '180px' },
            { label: c.sensitivity, width: '160px' },
            { label: c.navCorrections, width: '160px' },
            { label: c.heritageList, width: '120px' },
            { label: c.toPlace, end: true, sort: 'none', width: '120px' },
          ]}
          rows={stops.map((stop, i) => ({
            ...(i === chosen ? { is: 'chosen' as const } : i === off ? { is: 'off' as const } : {}),
            cells: [
              <Disc key="n" n={stop.order} {...(i === off ? { is: 'off' as const } : {})} />,
              <NameCell
                key="name"
                lead={<KindTile kind={stop.kind} />}
                name={stop.name[lang]}
                note={stop.built[lang]}
              />,
              kindName(c, stop.kind),
              i === chosen ? (
                <Tag key="s" label={c.sensitive.religion} is="warn" />
              ) : (
                <Quiet key="s">{c.no}</Quiet>
              ),
              i === chosen ? (
                <Tag key="c" label={c.corrections(1)} is="warn" icon="flag" />
              ) : (
                <Quiet key="c">{c.no}</Quiet>
              ),
              <Mark key="h" on={stop.heritage} yes={c.listed} no={c.notListed} />,
              <Num key="m" value={c.metres(stop.legMetres)} />,
            ],
          }))}
          foot={{
            label: `${c.total} · ${String(stops.length)}`,
            span: 6,
            cells: [
              <Num
                key="m"
                value={c.metres(stops.reduce((sum, stop) => sum + stop.legMetres, 0))}
              />,
            ],
          }}
        />
      </Sample>
    );
  },
};

export const consolePanes: Specimen = {
  id: 'console-panes',
  render: ({ lang }) => {
    const c = wordsOf(lang);
    const stops = data.stops.slice(0, 4);
    const chosen = at(stops, 1);
    return (
      <Sample flush>
        <Split columns="400px minmax(0, 1fr) 420px">
          <Pane flush>
            <List name={c.navPlacesList} title={c.navPlacesList} level={3}>
              {stops.map((stop, i) => (
                <ListItem
                  key={stop.order}
                  lead={<KindTile kind={stop.kind} />}
                  title={stop.name[lang]}
                  note={stop.built[lang]}
                  at={stop.arrive}
                  tags={
                    i === 1 ? (
                      <Tag label={c.sensitive.religion} is="warn" />
                    ) : (
                      <Tag label={c.dossierIs.draft} />
                    )
                  }
                  chosen={i === 1}
                />
              ))}
            </List>
          </Pane>
          <Pane
            title={chosen.name[lang]}
            note={chosen.built[lang]}
            tools={<Tag label={c.dossierIs.draft} icon="edit" />}
            foot={<Button label={c.openDossier} kind="main" icon="dossier" />}
            level={3}
          >
            <Block title={c.dossier} level={4}>
              <Details
                items={[
                  { label: c.kind, value: kindName(c, chosen.kind) },
                  { label: c.heritageList, value: c.listed },
                  { label: c.story, value: c.storyWithheldLong },
                ]}
              />
            </Block>
            <Block title={c.navPlacesList} level={4}>
              <Skeleton rows={3} />
            </Block>
          </Pane>
          <Pane title={c.navCorrections} quiet level={3}>
            <Centred>
              <State icon="flag" title={c.noCorrections} text={c.noCorrectionsNote} level={4} />
            </Centred>
          </Pane>
        </Split>
      </Sample>
    );
  },
};
