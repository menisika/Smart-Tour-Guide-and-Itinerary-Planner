/**
 * Every port of `ports/` with its fault-injecting double (ADR-0027, point 6;
 * `NFR-11`): a double that fails, times out and — where the port has a wait —
 * answers slowly, so that a test can assert the degraded behaviour the
 * specification names. `tools/architecture-tests/src/runtime-rules.test.ts`
 * checks that every folder of `ports/` is here, that each double named exists
 * and is exported under its name, and fails when a port is added without one.
 *
 * A port whose double comes with a later step names that step; the check
 * fails for any other.
 */
export type PortFaultDouble =
  /** The double: a file of the port's folder, and the class it exports. */
  | { readonly double: string; readonly exported: string }
  /** The step that brings the double, with the adapter that first calls a provider. */
  | { readonly pending: string }
  /** A folder of `ports/` that is no port: what several ports share. */
  | { readonly notAPort: string };

export const portFaultDoubles: Readonly<Record<string, PortFaultDouble>> = {
  'identity-provider': {
    double: 'identity-provider/testing/faulty-identity-provider.ts',
    exported: 'FaultyIdentityProvider',
  },
  'object-store': {
    double: 'object-store/testing/faulty-object-store.ts',
    exported: 'FaultyObjectStore',
  },
  'job-launcher': {
    double: 'job-launcher/testing/faulty-job-executor.ts',
    exported: 'FaultyJobExecutor',
  },
  notifier: {
    double: 'notifier/testing/faulty-notifier.ts',
    exported: 'FaultyNotifier',
  },
  'web-pages': {
    double: 'web-pages/testing/faulty-web-pages.ts',
    exported: 'FaultyWebPages',
  },
  'language-model': {
    double: 'language-model/testing/faulty-language-model.ts',
    exported: 'FaultyLanguageModel',
  },
  'speech-recognition': { pending: 'S1.5-01' },
  'speech-synthesis': { pending: 'S1.5-01' },
  replay: { notAPort: 'the recordings the replay adapters of the model and speech ports read' },
};
