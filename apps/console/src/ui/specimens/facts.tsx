import {
  Button,
  IconButton,
  Input,
  Seg,
  Select,
  Stepper,
  Switch,
  Textarea,
} from '../components/controls.tsx';
import { Fact, Facts, Story } from '../components/facts.tsx';
import { Form, FormRow } from '../components/forms.tsx';
import { Pane, Sample, Split } from '../components/layout.tsx';
import { Tag } from '../components/marks.tsx';
import { at, Cite, data, day, extract, kindName, passageOf, wordsOf } from './data.tsx';
import type { Specimen } from './specimen.ts';

/** Facts with their sources, a Story as it will be heard, and the rows of a form. */

export const consoleFacts: Specimen = {
  id: 'console-facts',
  render: ({ lang }) => {
    const c = wordsOf(lang);
    const { sentences } = passageOf(lang);
    const keys = (n: number) => (
      <>
        <IconButton icon="edit" name={`${c.editFact} ${String(n)}`} />
        <IconButton icon="flag" name={`${c.markSensitive} ${String(n)}`} on={false} />
        <IconButton icon="trash" name={`${c.removeFact} ${String(n)}`} />
      </>
    );
    const theme = (n: number) => <Tag label={at(c.themes, n)} />;
    return (
      <Sample flush narrow>
        <Facts>
          <Fact
            n={1}
            text={at(sentences, 0).text}
            sources={<Cite lang={lang} />}
            tags={theme(0)}
            tools={keys(1)}
          />
          <Fact
            n={2}
            text={at(sentences, 1).text}
            sources={<Cite lang={lang} />}
            is="flagged"
            note={c.factHasCorrection('C-0412')}
            tags={
              <>
                {theme(0)}
                {theme(1)}
              </>
            }
            tools={keys(2)}
          />
          <Fact
            n={3}
            text={at(sentences, 2).text}
            sources={<Cite lang={lang} />}
            is="removed"
            note={c.factRemoved(c.roles.curator)}
            tools={<Button label={c.putBack} kind="quiet" icon="undo" />}
          />
        </Facts>
      </Sample>
    );
  },
};

export const consoleStory: Specimen = {
  id: 'console-story',
  render: ({ lang }) => {
    const c = wordsOf(lang);
    const passage = passageOf(lang);
    const current = at(passage.sentences, passage.current);
    const title = `${c.fact} ${String(passage.current + 1)}`;
    return (
      <Sample flush>
        <Split columns="minmax(0, 1fr) 520px">
          <Pane
            title={c.storyPreview}
            note={c.storyPreviewNote}
            tools={
              <>
                <Tag label={c.madeAuto} is="info" />
                <Tag label={c.storyNotVerified} />
              </>
            }
            level={3}
          >
            <Story
              lang={lang}
              sentences={passage.sentences.map((sentence, i) => ({
                text: sentence.text,
                facts: [i + 1],
                // The sentence a listener pointed at, and one that lost its fact: samples of a state.
                ...(i === passage.current
                  ? { is: 'picked' as const }
                  : i === passage.sentences.length - 1
                    ? { is: 'lost' as const }
                    : {}),
              }))}
            />
          </Pane>
          <Pane
            title={title}
            foot={
              <>
                <Button label={c.cancel} kind="quiet" />
                <Button label={c.saveFact} kind="main" />
              </>
            }
            level={3}
          >
            <Textarea name={title} value={current.text} />
          </Pane>
        </Split>
      </Sample>
    );
  },
};

export const consoleForm: Specimen = {
  id: 'console-form',
  render: ({ lang }) => {
    const c = wordsOf(lang);
    const stop = at(data.stops, 10);
    const from = c.fromSource(c.sourceNames.osm, day(extract, lang));
    return (
      <Sample narrow>
        <Form>
          <FormRow
            label={c.name}
            control={<Input name={c.name} value={stop.name[lang]} />}
            from={from}
          />
          <FormRow
            label={c.kind}
            control={
              <>
                <Select
                  name={c.kind}
                  value={stop.kind}
                  icon="ensemble"
                  options={Object.keys(c.kinds).map((kind) => ({
                    value: kind,
                    label: kindName(c, kind),
                  }))}
                />
                <Seg
                  name={c.experienced}
                  items={[{ label: c.outside }, { label: c.inside }]}
                  chosen={0}
                />
              </>
            }
            from={from}
          />
          <FormRow
            label={c.openingHours}
            control={
              <>
                <Input name={c.openingHours} hint={c.hoursNotSet} />
                <Tag label={c.hoursUnknown} is="warn" />
              </>
            }
            from={c.notInSources}
          />
          <FormRow
            label={c.triggerRadius}
            control={
              <Stepper name={c.triggerRadius} value={c.metres(35)} less={c.less} more={c.more} />
            }
          />
          <FormRow
            label={c.manual}
            control={<Switch name={c.manual} on={false} label={c.manualNote} />}
          />
        </Form>
      </Sample>
    );
  },
};
