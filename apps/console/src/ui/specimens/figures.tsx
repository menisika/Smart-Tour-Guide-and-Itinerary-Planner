import { Button, IconButton } from '../components/controls.tsx';
import { Bars, Columns, Figures, Meter } from '../components/figures.tsx';
import { Band, Block, Pane, Sample, Split } from '../components/layout.tsx';
import { Tag } from '../components/marks.tsx';
import { Checklist, Notice, Run, type RunStep } from '../components/records.tsx';
import { Accented, Audio, Stress } from '../components/sound.tsx';
import { at, data, passageOf, wordsOf } from './data.tsx';
import type { Specimen } from './specimen.ts';

/** Key figures and small charts, a recording and a word with its stress, a run. */

export const consoleFigures: Specimen = {
  id: 'console-figures',
  render: ({ lang }) => {
    const c = wordsOf(lang);
    const { route } = data;
    const stops = data.stops.slice(0, 6);
    const far = Math.max(...stops.map((stop) => stop.legMetres));
    const used = route.totalMinutes / route.budgetMinutes;
    return (
      <Sample flush>
        <Band>
          <Figures
            items={[
              { value: String(route.stopCount), label: c.navPlacesList },
              {
                value: String(route.totalMinutes),
                unit: c.of(route.budgetMinutes),
                label: c.progress,
                is: 'ok',
                note: c.withinBudget,
              },
              { value: c.metres(route.walkingMetres), label: c.distance },
            ]}
          />
        </Band>
        <Split columns="minmax(0, 1.2fr) minmax(0, 1fr) minmax(0, 1fr)">
          <Pane title={c.distance} level={3}>
            <Bars
              name={c.distance}
              items={stops.map((stop) => ({
                label: stop.name[lang],
                value: c.metres(stop.legMetres),
                share: stop.legMetres / far,
                ...(stop.legMetres === far ? { is: 'warn' as const } : {}),
              }))}
            />
          </Pane>
          <Pane title={c.toPlace} level={3}>
            <Columns
              name={c.toPlace}
              items={stops.map((stop) => ({
                label: String(stop.order),
                value: String(stop.legMinutes),
                share: stop.legMetres / far,
              }))}
            />
          </Pane>
          <Pane title={c.progress} level={3}>
            <Meter
              name={c.progress}
              share={used}
              lead={c.outOf(String(route.totalMinutes), String(route.budgetMinutes))}
              rest={c.withinBudget}
              parts={[{ share: used, is: 'ok' }]}
            />
          </Pane>
        </Split>
      </Sample>
    );
  },
};

export const consoleAudio: Specimen = {
  id: 'console-audio',
  render: ({ lang }) => {
    const c = wordsOf(lang);
    const passage = passageOf(lang);
    const word = c.stressSample;
    return (
      <Sample flush>
        <Split columns="minmax(0, 1fr) 520px">
          <Pane title={c.narration} level={3}>
            <Audio
              title={c.narrationIn(c.languages[lang])}
              seconds={passage.total}
              played={0.4}
              playing
              say={c.pause}
              tags={<Tag label={c.transcriptOk} is="ok" />}
              tools={<IconButton icon="reload" name={c.regenNarration} />}
            />
            <Audio
              title={c.audioBefore}
              seconds={at(passage.sentences, 1).startsAt}
              say={c.play}
              seed={4}
              tags={<Tag label={c.transcriptDiffers} is="stop" />}
            />
          </Pane>
          <Pane title={c.stress} note={c.stressHint} level={3}>
            <Stress name={c.stress} word={word} say={c.stressOn} />
            <Block>
              <Notice is="ok" lead={c.stressSet} rest={<Accented word={word} />} />
            </Block>
          </Pane>
        </Split>
      </Sample>
    );
  },
};

/** The steps of a run of the Preparation, in their order. */
const STEPS = ['gather', 'facts', 'stories', 'verify', 'narration', 'transcribe'] as const;
/** How many Places have passed each step: a sample of a state. */
const PASSED = [11, 11, 9, 9, 7, 7];
const PLACES = 11;

export const consoleRun: Specimen = {
  id: 'console-run',
  render: ({ lang }) => {
    const c = wordsOf(lang);
    return (
      <Sample narrow>
        <Run
          steps={STEPS.map((id, i): RunStep => {
            const passed = at(PASSED, i);
            return {
              label: c.steps[id],
              value: `${String(passed)} / ${String(PLACES)}`,
              share: passed / PLACES,
              is: i < 2 ? 'done' : i === 4 ? 'failed' : i === 5 ? 'wait' : 'now',
              ...(i === 4 ? { note: c.stepFailed(1) } : {}),
            };
          })}
        />
        <Block title={c.beforeVerify} level={3}>
          <Checklist
            items={[
              { is: 'ok', lead: c.checkSources, rest: c.checkSourcesRest(6) },
              {
                is: 'warn',
                lead: c.checkVoice,
                rest: c.checkVoiceRest,
                tool: <Button label={c.navPronunciation} kind="quiet" icon="speaker" />,
              },
              { is: 'info', lead: c.checkSensitive, rest: c.checkSensitiveRest },
            ]}
          />
        </Block>
      </Sample>
    );
  },
};
