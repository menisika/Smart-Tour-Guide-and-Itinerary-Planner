import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { defaultLocale, supportedLocales } from '@promenade/i18n';
import { z } from 'zod';

/**
 * Adapters that exist for the speech ports. Only `replay` exists so far; the
 * adapters of ADR-0014 are added to this list when they are written.
 */
const adapterSchema = z.enum(['replay']);

export type AdapterName = z.infer<typeof adapterSchema>;

/**
 * Adapters of the language-model port (ADR-0004, point 2): `replay` answers
 * from recordings and calls nothing; `openai-compatible` calls any host of
 * the OpenAI protocol — Groq, OpenRouter — at the address configuration
 * names, with the key of the variable it names.
 */
const languageModelAdapterSchema = z.enum(['replay', 'openai-compatible']);

/**
 * Adapters of the speech-synthesis port (ADR-0014, point 1): `replay` answers
 * from recordings; `piper` asks the free local synthesiser of `docker/piper`
 * at the address configuration names (S1.11-01).
 */
const speechSynthesisAdapterSchema = z.enum(['replay', 'piper']);

export type SpeechSynthesisAdapterName = z.infer<typeof speechSynthesisAdapterSchema>;

export type LanguageModelAdapterName = z.infer<typeof languageModelAdapterSchema>;

/**
 * The model of one task (ADR-0004, point 13): its name at the host, and its
 * parameters. A task the table does not name takes the row `*`.
 */
const taskModelSchema = z.strictObject({
  model: z.string().min(1).max(128),
  temperature: z.number().min(0).max(2).optional(),
  /** How long a reasoning model thinks before it answers, where the host takes it. */
  reasoningEffort: z.enum(['low', 'medium', 'high']).optional(),
});

export type TaskModel = z.infer<typeof taskModelSchema>;

const taskModelsSchema = z
  .string()
  .min(2)
  .transform((text, context) => {
    try {
      return JSON.parse(text) as unknown;
    } catch {
      context.addIssue({ code: 'custom', message: 'the models of the tasks are a JSON object' });
      return z.NEVER;
    }
  })
  .pipe(z.record(z.string().min(1).max(64), taskModelSchema));

/**
 * The adapter settings have no default on purpose: a deployment that forgot to
 * choose must fail at start-up rather than quietly replay recordings.
 */
const versionSchema = z
  .string()
  .regex(/^\d+\.\d+\.\d+$/, 'a version is major.minor.patch')
  .default('0.0.0');

const environmentSchema = z.object({
  NODE_ENV: z.string().optional(),
  PORT: z.coerce.number().int().min(1).max(65535).default(8080),
  DATABASE_URL: z.string().min(1),
  DATABASE_URL_DIRECT: z.string().min(1).optional(),
  LANGUAGE_MODEL_ADAPTER: languageModelAdapterSchema,
  LANGUAGE_MODEL_BASE_URL: z.url().optional(),
  /** The name of the variable that holds the key: a key is never configuration itself. */
  LANGUAGE_MODEL_KEY_VARIABLE: z
    .string()
    .regex(/^[A-Z][A-Z0-9_]*$/, 'the name of an environment variable')
    .optional(),
  LANGUAGE_MODEL_TASKS: taskModelsSchema.optional(),
  SPEECH_SYNTHESIS_ADAPTER: speechSynthesisAdapterSchema,
  SPEECH_SYNTHESIS_URL: z.url().optional(),
  /** The voice of each language, `ru=ru_RU-dmitri-medium,en=en_GB-alba-medium` (ADR-0014, point 3). */
  SPEECH_VOICES: z
    .string()
    .regex(/^[a-z]{2}=[\w.-]+(,[a-z]{2}=[\w.-]+)*$/)
    .optional(),
  SPEECH_RECOGNITION_ADAPTER: adapterSchema,
  OBJECT_STORE_ENDPOINT: z.url(),
  OBJECT_STORE_LINK_ENDPOINT: z.url().optional(),
  OBJECT_STORE_REGION: z.string().min(1).default('auto'),
  OBJECT_STORE_ACCESS_KEY_ID: z.string().min(1),
  OBJECT_STORE_SECRET_ACCESS_KEY: z.string().min(1),
  OBJECT_STORE_PUBLIC_BUCKET: z.string().min(1),
  OBJECT_STORE_PRIVATE_BUCKET: z.string().min(1),
  OBJECT_STORE_PUBLIC_BASE_URL: z.url(),
  MINIMUM_CLIENT_VERSION_MOBILE: versionSchema,
  MINIMUM_CLIENT_VERSION_WEB: versionSchema,
  MINIMUM_CLIENT_VERSION_CONSOLE: versionSchema,
  CITY_MAP_SOURCE: z.string().min(1).optional(),
  CITY_STREETS_SOURCE: z.string().min(1).optional(),
  FIXED_CITY_SEED_DIR: z.string().min(1).optional(),
  SOURCE_CACHE_DIR: z.string().min(1).optional(),
  DUCKDB_EXTENSION_DIR: z.string().min(1).optional(),
  SOURCES_USER_AGENT: z
    .string()
    .min(1)
    .max(256)
    .default('Promenade/0.0 (+https://github.com/menisika/Smart-Tour-Guide-and-Itinerary-Planner)'),
  WIKIDATA_QUERY_ENDPOINT: z.url().default('https://query-next.wikidata.org/sparql'),
  FIXED_CITY_SOURCES: z.string().min(1).optional(),
  FIXED_CITY_GATHERING: z.string().min(1).optional(),
  FIXED_CITY_DECISIONS: z.string().min(1).optional(),
  LOCAL_SERVICE_ENDPOINTS: z.enum(['true', 'false']).default('false'),
  PMTILES_BIN: z.string().min(1).optional(),
  PLANNER_POOL_SIZE: z.coerce.number().int().min(1).max(64).default(2),
  PLANNER_POOL_QUEUE_LENGTH: z.coerce.number().int().min(0).max(1024).default(8),
  PLANNER_TIMEOUT_SECONDS: z.coerce.number().int().min(1).max(600).default(10),
  FIREBASE_PROJECT_ID: z.string().min(1),
  FIREBASE_AUTH_EMULATOR_HOST: z.string().min(1).optional(),
  TRUSTED_PROXY_HOPS: z.coerce.number().int().min(0).max(8).default(0),
  RATE_LIMIT_CHEAP_MAX_REQUESTS: z.coerce.number().int().min(1).default(300),
  RATE_LIMIT_CHEAP_WINDOW_SECONDS: z.coerce.number().int().min(1).default(60),
  RATE_LIMIT_ROUTE_REQUESTS_MAX: z.coerce.number().int().min(1).default(60),
  RATE_LIMIT_ROUTE_REQUESTS_WINDOW_SECONDS: z.coerce.number().int().min(1).default(3600),
  RATE_LIMIT_INVITATION_ANSWERS_MAX: z.coerce.number().int().min(1).default(30),
  RATE_LIMIT_INVITATION_ANSWERS_WINDOW_SECONDS: z.coerce.number().int().min(1).default(3600),
  RECORDINGS_DIR: z.string().min(1).optional(),
  PUBLIC_WEB_DIR: z.string().min(1).optional(),
  PREVIEW_FONT_DIR: z.string().min(1).optional(),
  SCHEDULER_SECRET: z.string().min(16).max(256).optional(),
  SMTP_URL: z
    .string()
    .regex(
      /^smtps?:\/\/[^\s]+$/,
      'an SMTP server is smtp://host:port or smtps://user:key@host:port',
    )
    .optional(),
  NOTIFICATIONS_FROM: z
    .string()
    .min(3)
    .max(256)
    .default('Promenade <notifications@promenade.test>'),
  NOTIFICATIONS_LANGUAGE: z.enum(supportedLocales).default(defaultLocale),
  PROMENADE_ALERT_EMAIL: z.email().max(254).optional(),
  WEBSITE_RECORDINGS: z.string().min(1).optional(),
});

/** At most `maxRequests` in every `windowSeconds`. */
export interface RequestLimit {
  readonly maxRequests: number;
  readonly windowSeconds: number;
}

export interface AppConfig {
  readonly port: number;
  /** Connection for the API. In the cloud this is the pooler (ADR-0010, point 9). */
  readonly databaseUrl: string;
  /** Direct connection, for migrations, the worker and batch jobs. */
  readonly databaseUrlDirect: string;
  readonly adapters: {
    readonly languageModel: LanguageModelAdapterName;
    readonly speechSynthesis: SpeechSynthesisAdapterName;
    readonly speechRecognition: AdapterName;
  };
  /**
   * The host of the `openai-compatible` adapter (ADR-0004, points 2 and 13):
   * its address, the key read from the variable configuration names — `null`
   * when that variable is empty, and then the port answers that no model is
   * reachable —, and the model of each task. `null` for the `replay` adapter.
   */
  readonly languageModelHost: {
    readonly baseUrl: string;
    readonly apiKey: string | null;
    readonly tasks: Readonly<Record<string, TaskModel>>;
  } | null;
  /**
   * The free local synthesiser of the `piper` adapter — its address — and the
   * voice of each language, whichever adapter speaks (ADR-0014, point 3).
   */
  readonly speech: {
    readonly synthesiserUrl: string | null;
    readonly voices: Readonly<Record<string, string>>;
  };
  /** The S3-compatible store behind the `ObjectStore` port (ADR-0010, point 3). */
  readonly objectStore: {
    /** Where the API reaches the store. */
    readonly endpoint: string;
    /** The address of the store as devices see it; signed links are made for it. */
    readonly linkEndpoint: string;
    readonly region: string;
    readonly accessKeyId: string;
    readonly secretAccessKey: string;
    readonly publicBucket: string;
    readonly privateBucket: string;
    /** The address under which the public bucket is served, without a trailing slash. */
    readonly publicBaseUrl: string;
  };
  /**
   * The oldest version of each client the API serves; older ones get
   * `client.update-required` (ADR-0025, point 4). `0.0.0` serves every version.
   */
  readonly minimumClientVersion: {
    readonly mobile: string;
    readonly web: string;
    readonly console: string;
  };
  /**
   * The pool of planner threads (ADR-0003, point 4): how many plans run at
   * once, and how many more wait before the next is refused with
   * `server.busy`. Two and eight are starting values, to be set from the load
   * test of `S2.0-10`. And how long a thread may plan one request before the
   * run is stopped and answered with `planning.timed-out` (`S1.1-12`).
   */
  readonly plannerPool: {
    readonly size: number;
    readonly queueLength: number;
    readonly timeoutSeconds: number;
  };
  /**
   * Firebase Authentication, behind the `IdentityProvider` port (ADR-0019).
   * The project has no default on purpose: a deployment that forgot to name it
   * must fail at start-up rather than verify tokens of another project.
   */
  readonly identity: {
    readonly firebaseProjectId: string;
    /** The emulator, `host:port`, in the local environment; `null` in the cloud. */
    readonly firebaseAuthEmulatorHost: string | null;
  };
  /**
   * How many proxies stand between the caller and the API. With none — the
   * local environment — the network address of a request is the one of its
   * connection; in the cloud the platform's front end is one hop, and the
   * address is read from what it forwards. A wrong number makes every caller
   * without a token share one limit, or lets a caller choose its own key
   * (ADR-0028, point 1).
   */
  readonly trustedProxyHops: number;
  /**
   * The limits of requests the API starts with (ADR-0028). An Administrator
   * changes one without a release by a row of `platform.rate_limit`, which
   * takes precedence. All four numbers are starting values.
   */
  readonly rateLimits: {
    /** Every endpoint of `/api`, limited in the process, per caller. */
    readonly cheap: RequestLimit;
    /** Route requests, counted in the database, per caller. */
    readonly routeRequest: RequestLimit;
    /**
     * Answers to an Invitation, counted in the database, per caller: no
     * account stands behind them, so the coarse network address of a
     * browser is what is counted (ADR-0028, points 3 and 5; S1.11-01).
     */
    readonly invitationAnswer: RequestLimit;
  };
  /**
   * What the build of a city version reads (S1.1-06). The API serves without
   * any of it; a build without the value it needs fails and says which.
   */
  readonly cityData: {
    /**
     * The archive the base map of a city is cut from: an address or a path
     * (ADR-0008). Replacing the source of the map is changing this value.
     */
    readonly mapSource: string | null;
    /** The `pmtiles` tool, when it is not on the path. */
    readonly mapTool: string | null;
    /** The extract of streets the pedestrian graph is built from: a path. */
    readonly streetsSource: string | null;
    /** The folder of the seed of the fixed town, which the job `fixed-city` loads. */
    readonly fixedCitySeedDir: string | null;
    /** The answers recorded for the Sources of the fixed town: the index its doubles serve. */
    readonly fixedCitySources: string | null;
    /**
     * The gathering file of the fixed town's invented country (S1.3-04): the
     * job `fixed-city` gathers and matches the town's Places from the doubles
     * of `fixedCitySources` with it, and so does `places-gather`.
     */
    readonly fixedCityGathering: string | null;
    /** The decisions the fixed town's Curator made, written through the Curator's path after its gathering. */
    readonly fixedCityDecisions: string | null;
    /**
     * The SPARQL endpoint of the query service of Wikidata (S1.3-03): the
     * second version of the service, `query-next`, until the first ends in
     * June 2027 and the address changes — a setting, not code.
     */
    readonly wikidataQueryEndpoint: string;
    /**
     * Where the files of Source snapshots are cached on this machine (S1.1-10).
     * Only a cache: every file is kept in the private bucket under its hash,
     * and a missing or changed one is fetched again from there.
     */
    readonly sourceCacheDir: string;
    /**
     * Where DuckDB finds its extensions (ADR-0031, point 16). The image brings
     * the spatial extension with it; elsewhere it is fetched into this folder
     * at its first use.
     */
    readonly duckdbExtensionDir: string;
    /**
     * How a request to a Source names the client (the `User-Agent`): the
     * project and the address of its repository, and nothing personal
     * (ADR-0030, point 6).
     */
    readonly sourcesUserAgent: string;
  };
  /**
   * Whether the service endpoints of `/api/service` answer (S1.1-10): `true` in
   * the local environment only. Elsewhere they answer `request.not-found`.
   */
  readonly serviceEndpoints: boolean;
  /** Whether every answer is checked against its schema: everywhere but production. */
  readonly validateResponses: boolean;
  /** Where the replay adapters find recorded responses. */
  readonly recordingsDir: string;
  /** The exported public web (`client/` and `server/`), or `null` when it is not mounted. */
  readonly publicWebDir: string | null;
  /**
   * The WOFF2 files of the face the numbers of a link preview are set in
   * (S1.2-04): the repository's `design/assets/fonts/unbounded` unless set.
   */
  readonly previewFontDir: string;
  /**
   * The credential of the scheduler that calls the hourly tick (ADR-0024,
   * rule 3; S1.3-07): in the local environment a secret shared with the cron
   * container, sent in the header `x-promenade-scheduler`. `null` refuses
   * every call of the scheduler's endpoints. S2.0-11 replaces it with the
   * identity token of the cloud's scheduler.
   */
  readonly scheduler: { readonly secret: string | null };
  /**
   * Notifications (ADR-0020): the e-mail channel of the `Notifier` port and
   * who the alerts of the base go to.
   */
  readonly notifications: {
    /**
     * The SMTP server of the e-mail channel: the mail catcher locally, a
     * provider's relay with its credentials in the cloud. `null` — nothing is
     * sent, and every outbox entry waits until one is named.
     */
    readonly smtpUrl: string | null;
    /** The sender, `Name <address>`. */
    readonly from: string;
    /**
     * The address of the Administrators, whom the alerts of the base go to
     * (ADR-0031, point 12): `identity.person` holds no address of a person
     * before S1.8-01. `null` — an alert waits in the outbox until one is named.
     */
    readonly alertEmail: string | null;
    /**
     * The language a notification is written in. Its readers are the
     * Administrators of one deployment, whose language no record holds yet;
     * a person's own language comes with their address and preferences (S1.8-01, `NTF-5`).
     */
    readonly language: (typeof supportedLocales)[number];
  };
  /**
   * The website Freshness Check (ADR-0031, point 17): where its client reads
   * the Places' own websites. `null` — the websites themselves, one request
   * each under `SOURCES_USER_AGENT`; a file — the pages recorded in it,
   * replayed with no request leaving the machine (`WEBSITE_RECORDINGS`).
   */
  readonly websites: { readonly recordings: string | null };
}

export const APP_CONFIG = Symbol('APP_CONFIG');

export class InvalidConfigurationError extends Error {
  constructor(problems: readonly string[]) {
    super(`Invalid configuration:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`);
    this.name = 'InvalidConfigurationError';
  }
}

/** `recordings/` next to `src/` and `dist/`, wherever the package is installed. */
const defaultRecordingsDir = fileURLToPath(new URL('../../../recordings', import.meta.url));
const defaultPreviewFontDir = fileURLToPath(
  new URL('../../../../../design/assets/fonts/unbounded', import.meta.url),
);

export function loadAppConfig(environment: NodeJS.ProcessEnv): AppConfig {
  const parsed = environmentSchema.safeParse(environment);
  if (!parsed.success) {
    throw new InvalidConfigurationError(
      parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`),
    );
  }

  const values = parsed.data;
  const keyOf = (name: string | undefined): string | null => {
    const key = name === undefined ? undefined : environment[name]?.trim();
    return key === undefined || key === '' ? null : key;
  };
  if (values.SPEECH_SYNTHESIS_ADAPTER === 'piper' && values.SPEECH_SYNTHESIS_URL === undefined) {
    throw new InvalidConfigurationError([
      'SPEECH_SYNTHESIS_URL: required by SPEECH_SYNTHESIS_ADAPTER=piper',
    ]);
  }
  if (values.LANGUAGE_MODEL_ADAPTER === 'openai-compatible') {
    const missing = [
      ...(values.LANGUAGE_MODEL_BASE_URL === undefined ? ['LANGUAGE_MODEL_BASE_URL'] : []),
      ...(values.LANGUAGE_MODEL_TASKS === undefined ? ['LANGUAGE_MODEL_TASKS'] : []),
    ];
    if (missing.length > 0) {
      throw new InvalidConfigurationError(
        missing.map((name) => `${name}: required by LANGUAGE_MODEL_ADAPTER=openai-compatible`),
      );
    }
  }
  return {
    port: values.PORT,
    databaseUrl: values.DATABASE_URL,
    databaseUrlDirect: values.DATABASE_URL_DIRECT ?? values.DATABASE_URL,
    adapters: {
      languageModel: values.LANGUAGE_MODEL_ADAPTER,
      speechSynthesis: values.SPEECH_SYNTHESIS_ADAPTER,
      speechRecognition: values.SPEECH_RECOGNITION_ADAPTER,
    },
    languageModelHost:
      values.LANGUAGE_MODEL_ADAPTER === 'openai-compatible'
        ? {
            baseUrl: (values.LANGUAGE_MODEL_BASE_URL ?? '').replace(/\/+$/, ''),
            apiKey: keyOf(values.LANGUAGE_MODEL_KEY_VARIABLE),
            tasks: values.LANGUAGE_MODEL_TASKS ?? {},
          }
        : null,
    speech: {
      synthesiserUrl: values.SPEECH_SYNTHESIS_URL?.replace(/\/+$/, '') ?? null,
      voices: Object.fromEntries(
        (values.SPEECH_VOICES ?? '')
          .split(',')
          .filter((pair) => pair !== '')
          .map((pair) => pair.split('=') as [string, string]),
      ),
    },
    objectStore: {
      endpoint: values.OBJECT_STORE_ENDPOINT,
      linkEndpoint: values.OBJECT_STORE_LINK_ENDPOINT ?? values.OBJECT_STORE_ENDPOINT,
      region: values.OBJECT_STORE_REGION,
      accessKeyId: values.OBJECT_STORE_ACCESS_KEY_ID,
      secretAccessKey: values.OBJECT_STORE_SECRET_ACCESS_KEY,
      publicBucket: values.OBJECT_STORE_PUBLIC_BUCKET,
      privateBucket: values.OBJECT_STORE_PRIVATE_BUCKET,
      publicBaseUrl: values.OBJECT_STORE_PUBLIC_BASE_URL.replace(/\/+$/, ''),
    },
    minimumClientVersion: {
      mobile: values.MINIMUM_CLIENT_VERSION_MOBILE,
      web: values.MINIMUM_CLIENT_VERSION_WEB,
      console: values.MINIMUM_CLIENT_VERSION_CONSOLE,
    },
    plannerPool: {
      size: values.PLANNER_POOL_SIZE,
      queueLength: values.PLANNER_POOL_QUEUE_LENGTH,
      timeoutSeconds: values.PLANNER_TIMEOUT_SECONDS,
    },
    identity: {
      firebaseProjectId: values.FIREBASE_PROJECT_ID,
      firebaseAuthEmulatorHost: values.FIREBASE_AUTH_EMULATOR_HOST ?? null,
    },
    trustedProxyHops: values.TRUSTED_PROXY_HOPS,
    rateLimits: {
      cheap: {
        maxRequests: values.RATE_LIMIT_CHEAP_MAX_REQUESTS,
        windowSeconds: values.RATE_LIMIT_CHEAP_WINDOW_SECONDS,
      },
      routeRequest: {
        maxRequests: values.RATE_LIMIT_ROUTE_REQUESTS_MAX,
        windowSeconds: values.RATE_LIMIT_ROUTE_REQUESTS_WINDOW_SECONDS,
      },
      invitationAnswer: {
        maxRequests: values.RATE_LIMIT_INVITATION_ANSWERS_MAX,
        windowSeconds: values.RATE_LIMIT_INVITATION_ANSWERS_WINDOW_SECONDS,
      },
    },
    cityData: {
      mapSource: values.CITY_MAP_SOURCE ?? null,
      mapTool: values.PMTILES_BIN ?? null,
      streetsSource: values.CITY_STREETS_SOURCE ?? null,
      fixedCitySeedDir: values.FIXED_CITY_SEED_DIR ?? null,
      fixedCitySources: values.FIXED_CITY_SOURCES ?? null,
      fixedCityGathering: values.FIXED_CITY_GATHERING ?? null,
      fixedCityDecisions: values.FIXED_CITY_DECISIONS ?? null,
      wikidataQueryEndpoint: values.WIKIDATA_QUERY_ENDPOINT,
      sourceCacheDir: values.SOURCE_CACHE_DIR ?? join(tmpdir(), 'promenade-sources'),
      duckdbExtensionDir:
        values.DUCKDB_EXTENSION_DIR ??
        join(values.SOURCE_CACHE_DIR ?? join(tmpdir(), 'promenade-sources'), 'duckdb-extensions'),
      sourcesUserAgent: values.SOURCES_USER_AGENT,
    },
    serviceEndpoints: values.LOCAL_SERVICE_ENDPOINTS === 'true',
    validateResponses: values.NODE_ENV !== 'production',
    recordingsDir: values.RECORDINGS_DIR ?? defaultRecordingsDir,
    publicWebDir: values.PUBLIC_WEB_DIR ?? null,
    previewFontDir: values.PREVIEW_FONT_DIR ?? defaultPreviewFontDir,
    scheduler: { secret: values.SCHEDULER_SECRET ?? null },
    notifications: {
      smtpUrl: values.SMTP_URL ?? null,
      from: values.NOTIFICATIONS_FROM,
      alertEmail: values.PROMENADE_ALERT_EMAIL ?? null,
      language: values.NOTIFICATIONS_LANGUAGE,
    },
    websites: { recordings: values.WEBSITE_RECORDINGS ?? null },
  };
}
