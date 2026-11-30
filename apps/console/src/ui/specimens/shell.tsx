import {
  Button,
  IconButton,
  Input,
  Select,
  Seg,
  Stepper,
  Switch,
  Tabs,
} from '../components/controls.tsx';
import { Block, Group, Sample } from '../components/layout.tsx';
import { Disc, KindTile, Mark, Person, Tag } from '../components/marks.tsx';
import { PageHead, Shell } from '../components/shell.tsx';
import { at, data, wordsOf } from './data.tsx';
import type { Specimen } from './specimen.ts';

/** The shell, the controls and the marks of the console. */

export const consoleShell: Specimen = {
  id: 'console-shell',
  render: ({ lang }) => {
    const c = wordsOf(lang);
    const stop = at(data.stops, 1);
    return (
      <Shell
        brand={c.brand}
        word={c.console}
        navName={c.navName}
        city={{ label: c.city, value: c.allCities }}
        nav={[
          {
            title: c.navKnowledge,
            items: [
              { icon: 'dossier', label: c.navDossiers, count: 12, current: true },
              { icon: 'speaker', label: c.navPronunciation },
              { icon: 'flag', label: c.navCorrections, count: 2 },
              { icon: 'download', label: c.navPreparation },
            ],
          },
          {
            title: c.navPlaces,
            items: [
              { icon: 'pin', label: c.navPlacesList },
              { icon: 'swap', label: c.navChangesShort, count: 4 },
            ],
          },
        ]}
        crumbs={[c.navDossiers, stop.name[lang]]}
        me={{ name: c.roles.curator, note: c.meNote }}
        role={c.roles.curator}
        say={{ search: c.search, hint: c.searchHint }}
        level={3}
        landmarks={false}
      >
        <PageHead
          level={3}
          lead={<KindTile kind={stop.kind} />}
          kicker={c.dossier}
          title={stop.name[lang]}
          tags={
            <>
              <Tag label={c.dossierIs.draft} icon="edit" />
              <Tag label={c.keyPlace} icon="key" />
            </>
          }
          actions={
            <>
              <Button label={c.history} kind="quiet" icon="history" />
              <Button label={c.markVerified} kind="main" icon="shield" />
            </>
          }
        />
      </Shell>
    );
  },
};

export const consoleControls: Specimen = {
  id: 'console-controls',
  render: ({ lang }) => {
    const c = wordsOf(lang);
    return (
      <Sample>
        <Block title={c.action}>
          <Group>
            <Button label={c.markVerified} kind="main" icon="shield" />
            <Button label={c.addFact} icon="plus" />
            <Button label={c.history} kind="quiet" icon="history" />
            <Button label={c.hide} kind="danger" icon="eyeOff" />
            <Button label={c.startPreparation} icon="download" disabled />
            <Button label={c.saveAndRedo} kind="main" busy />
            <IconButton icon="edit" name={c.editFact} />
            <IconButton icon="boundary" name={c.toolBoundary} on />
          </Group>
        </Block>
        <Block title={c.filter}>
          <Group>
            <Seg
              name={c.scope}
              items={[{ label: c.scopeCity }, { label: c.scopeArea }, { label: c.scopeList }]}
              chosen={1}
            />
            <Switch name={c.manual} on label={c.manual} />
            <Switch name={c.ticketNeeded} on={false} label={c.ticketNeeded} />
            <Stepper name={c.triggerRadius} value={c.metres(35)} less={c.less} more={c.more} />
            <Select
              name={c.kind}
              value="park"
              icon="park"
              options={Object.entries(c.subkinds).map(([value, label]) => ({ value, label }))}
            />
            <Input name={c.findPlace} hint={c.findPlace} icon="search" type="search" />
            <Input name={c.name} value={at(data.stops, 10).name[lang]} is="active" />
          </Group>
        </Block>
        <Block title={c.storyForms}>
          <Tabs
            name={c.storyForms}
            items={[
              { label: c.formPlace },
              { label: c.formMore, count: 2 },
              { label: c.formBridge },
            ]}
            chosen={0}
          />
        </Block>
      </Sample>
    );
  },
};

export const consoleMarks: Specimen = {
  id: 'console-marks',
  render: ({ lang }) => {
    const c = wordsOf(lang);
    return (
      <Sample>
        <Group>
          <Tag label={c.dossierIs.verified} is="ok" />
          <Tag label={c.sensitive.war} is="warn" />
          <Tag label={c.storyWithheld} is="stop" icon="lock" />
          <Tag label={c.madeAuto} is="info" />
          <Tag label={c.dossierIs.draft} icon="edit" />
          <Tag label={c.keyPlace} icon="key" />
          <Mark on yes={c.on} no={c.no} />
          <Mark on={false} yes={c.on} no={c.no} />
          <Disc n={1} />
          <Disc n={2} is="accent" />
          <Disc n={3} is="off" />
          <KindTile kind={at(data.stops, 1).kind} />
          <KindTile kind={at(data.stops, 4).kind} />
          <KindTile kind={at(data.stops, 10).kind} />
        </Group>
        <Block>
          <Group>
            <Person name={c.roles.curator} note={c.meNote} />
            <Person name={c.roles.administrator} />
          </Group>
        </Block>
      </Sample>
    );
  },
};
