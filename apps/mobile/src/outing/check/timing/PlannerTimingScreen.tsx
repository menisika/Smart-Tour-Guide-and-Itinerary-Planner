import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { useTranslator } from '../../../i18n/LocaleProvider';
import { Txt } from '../../../ui/base/Txt';
import { Action } from '../../../ui/controls/Action';
import { Bar } from '../../../ui/layout/Bar';
import { Heading } from '../../../ui/layout/Heading';
import { Page } from '../../../ui/layout/Page';
import { Figures } from '../../../ui/route/Figures';
import { Banner } from '../../../ui/states/Banner';
import { useTheme } from '../../../ui/theme/theme';
import { outingCheck } from '../check-store';
import { type PlannerTiming, TIMING_RUNS, timePlanner, timingProblem } from './planner-timing';

type Shown =
  | { readonly state: 'idle' }
  | { readonly state: 'running'; readonly done: number }
  | { readonly state: 'timed'; readonly timing: PlannerTiming };

/** The number of candidates of the fixed problem, read once. */
const CANDIDATES = timingProblem().candidates.filter(
  (candidate) => candidate.type === 'place',
).length;

/**
 * The timing of the planner on the phone (S1.3-10; `NFR-4`; ADR-0005,
 * point 6): the fixed problem of 150 candidates planned five times, the
 * first, the median and the slowest run, whether that is within two seconds,
 * and whether the build is the production one whose times mean something.
 * Each timing is written to the log of the device check.
 */
export function PlannerTimingScreen() {
  const theme = useTheme();
  const { space } = theme;
  const { t } = useTranslator();
  const [shown, setShown] = useState<Shown>({ state: 'idle' });

  const run = () => {
    setShown({ state: 'running', done: 0 });
    void timePlanner({
      onRun: (done) => {
        setShown({ state: 'running', done });
      },
    }).then((timing) => {
      setShown({ state: 'timed', timing });
      outingCheck.logTiming(timing);
    });
  };

  const ms = (value: number) => t('check.timing.ms', { ms: value });

  return (
    <Page
      bar={
        <Bar
          leadLabel={t('check.back')}
          onLead={() => {
            if (router.canGoBack()) router.back();
            else router.replace('/outing-check');
          }}
        />
      }
    >
      <View style={{ gap: space[20], paddingBottom: space[32] }}>
        <Heading
          title={t('check.timing.title')}
          note={t('check.timing.note', { candidates: CANDIDATES, runs: TIMING_RUNS })}
        />

        {shown.state === 'timed' ? (
          <View role="status" aria-live="polite" style={{ gap: space[16] }}>
            <Figures
              items={[
                { label: t('check.timing.first'), value: ms(shown.timing.firstMs), icon: 'timer' },
                { label: t('check.timing.median'), value: ms(shown.timing.medianMs) },
                { label: t('check.timing.slowest'), value: ms(shown.timing.slowestMs) },
              ]}
            />
            {shown.timing.withinLimit ? (
              <Banner
                icon="check"
                tone="ok"
                lead={t('check.timing.within.lead')}
                rest={t('check.timing.within.rest')}
              />
            ) : (
              <Banner
                icon="warning"
                tone="warn"
                lead={t('check.timing.over.lead')}
                rest={t('check.timing.over.rest')}
              />
            )}
            {shown.timing.mode === 'production' ? (
              <Txt type="body" tone="ink2">
                {t('check.timing.production', {
                  engine: shown.timing.engine === 'hermes' ? 'Hermes' : 'JavaScript',
                })}
              </Txt>
            ) : (
              <Banner
                icon="alert"
                tone="stop"
                lead={t('check.timing.development.lead')}
                rest={t('check.timing.development.rest')}
              />
            )}
            <Txt type="body" tone="ink2">
              {t('check.timing.stops', { count: shown.timing.stops })}
            </Txt>
          </View>
        ) : (
          <Txt type="body" tone="ink2" role="status" aria-live="polite">
            {shown.state === 'running'
              ? t('check.timing.running', { done: shown.done, runs: TIMING_RUNS })
              : t('check.timing.idle')}
          </Txt>
        )}

        <Action
          icon="timer"
          label={t(shown.state === 'timed' ? 'check.timing.again' : 'check.timing.start')}
          busy={shown.state === 'running'}
          disabled={shown.state === 'running'}
          onPress={run}
        />
      </View>
    </Page>
  );
}
