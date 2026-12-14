import { useCallback, useEffect, useState } from 'react';

import { ApiFailure } from './ask.ts';

/** What a screen waits for: not there yet, there, or failed with the API's code. */
export type Loaded<Value> =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly value: Value }
  | { readonly kind: 'failed'; readonly code: string; readonly at: Date };

const LOADING = { kind: 'loading' } as const;

/**
 * Loads what a screen shows, again whenever `key` changes or `reload` is
 * called; an answer that comes after the screen moved on is dropped. A
 * screen draws each of the three states (`docs/ui-rules.md`, 5.2). While a
 * new key loads, the answer of the old one is not shown.
 */
export function useLoaded<Value>(
  key: string,
  load: (signal: AbortSignal) => Promise<Value>,
): {
  readonly loaded: Loaded<Value>;
  readonly reload: () => void;
  readonly put: (value: Value) => void;
} {
  const [round, setRound] = useState(0);
  const asked = `${String(round)} ${key}`;
  const [answer, setAnswer] = useState<{
    readonly asked: string;
    readonly loaded: Loaded<Value>;
  } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal).then(
      (value) => {
        if (!controller.signal.aborted) setAnswer({ asked, loaded: { kind: 'ready', value } });
      },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        setAnswer({
          asked,
          loaded: {
            kind: 'failed',
            code: error instanceof ApiFailure ? error.code : 'server.unexpected',
            at: new Date(),
          },
        });
      },
    );
    return () => {
      controller.abort();
    };
    // `load` is the screen's function of `key`: a new key is a new load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked]);

  const reload = useCallback(() => {
    setRound((count) => count + 1);
  }, []);
  const put = useCallback(
    (value: Value) => {
      setAnswer({ asked, loaded: { kind: 'ready', value } });
    },
    [asked],
  );
  // A reload keeps showing what was there until the new answer comes.
  const shown =
    answer === null
      ? LOADING
      : answer.asked === asked
        ? answer.loaded
        : answer.asked.slice(answer.asked.indexOf(' ') + 1) === key &&
            answer.loaded.kind === 'ready'
          ? answer.loaded
          : LOADING;
  return { loaded: shown, reload, put };
}
