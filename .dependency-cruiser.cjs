/**
 * Import boundaries of the repository, checked by `pnpm lint:boundaries`.
 *
 * Every rule names the decision it enforces. The rules are exercised against
 * deliberately wrong code in `tools/architecture-tests`.
 *
 * A path is matched twice where a package could be imported by its name: as a
 * resolved file (`packages/planner/...`) and as an unresolved specifier
 * (`@promenade/planner`), so that a rule keeps working when resolution fails.
 */

const API_MODULES = '^apps/api/src/modules/';
const API_MODULE_INDEX = '^apps/api/src/modules/[^/]+/index\\.ts$';

/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    // ── ADR-0006, point 7 ────────────────────────────────────────────────
    {
      name: 'verifier-not-to-planner',
      comment:
        'The verifier shares no code with the planner, neither directly nor through another package (ADR-0006, point 7).',
      severity: 'error',
      from: { path: '^packages/verifier/' },
      to: { path: ['^packages/planner/', '^@promenade/planner($|/)'], reachable: true },
    },
    {
      name: 'verifier-only-on-contracts',
      comment:
        'The verifier depends only on the shared description of the constraints in `contracts` (ADR-0006, point 7).',
      severity: 'error',
      from: { path: '^packages/verifier/src/', pathNot: '\\.test\\.ts$' },
      to: {
        path: ['^packages/', '^apps/', '^@promenade/'],
        pathNot: ['^packages/verifier/', '^packages/contracts/', '^@promenade/contracts($|/)'],
      },
    },

    // ── ADR-0006, point 2; ADR-0009 ──────────────────────────────────────
    {
      name: 'integer-packages-not-to-geo',
      comment:
        'No coordinate enters `planner`, `verifier` or `routing`: they work in integers over indexes, and the package that computes with coordinates, `geo`, is kept out of all three (ADR-0006, point 2; S1.1-07).',
      severity: 'error',
      from: { path: '^packages/(planner|verifier|routing)/' },
      to: { path: ['^packages/geo/', '^@promenade/geo($|/)'] },
    },

    {
      name: 'testing-entry-only-from-tests',
      comment:
        'The generators of `@promenade/contracts/testing` are for tests and tools: they need fast-check and are not built into `dist`, so shipped code cannot load them (ADR-0006, point 7).',
      severity: 'error',
      from: {
        path: '^(apps|packages)/',
        pathNot: ['\\.test\\.tsx?$', '^packages/contracts/src/testing/'],
      },
      to: { path: ['^packages/contracts/src/testing/', '^@promenade/contracts/testing($|/)'] },
    },

    // ── ADR-0003, point 5 ────────────────────────────────────────────────
    {
      name: 'api-module-internals',
      comment:
        'A module of the API is used only through its public interface, `modules/<name>/index.ts`; its other files are internal (ADR-0003, point 5).',
      severity: 'error',
      from: { path: `${API_MODULES}([^/]+)/` },
      to: {
        path: API_MODULES,
        pathNot: [`${API_MODULES}$1/`, API_MODULE_INDEX],
      },
    },
    {
      name: 'api-module-internals-from-outside',
      comment:
        'Code outside the modules — entry points, the platform layer — also reaches a module only through `modules/<name>/index.ts` (ADR-0003, point 5).',
      severity: 'error',
      from: { path: '^apps/api/src/', pathNot: API_MODULES },
      to: { path: API_MODULES, pathNot: API_MODULE_INDEX },
    },
    {
      name: 'api-platform-not-to-modules',
      comment:
        'The platform layer and the ports serve the modules and know none of them (ADR-0003, point 5).',
      severity: 'error',
      from: { path: '^apps/api/src/(platform|ports)/' },
      to: { path: API_MODULES },
    },

    {
      name: 'api-modules-database-through-index',
      comment:
        'A module reaches the database through `platform/database/index.ts` only — the `sql` tag, `Database` and `UnitOfWork` — and never holds the pool, so that every statement it sends can be read and checked against its own schema (ADR-0003, point 5).',
      severity: 'error',
      from: { path: API_MODULES },
      to: {
        path: '^apps/api/src/platform/database/',
        pathNot: '^apps/api/src/platform/database/index\\.ts$',
      },
    },
    {
      name: 'api-modules-not-to-pg',
      comment:
        'A module does not talk to the database driver itself: a statement sent past `platform/database` escapes the check of schema ownership (ADR-0003, point 5).',
      severity: 'error',
      from: { path: API_MODULES },
      to: { path: ['(^|/)node_modules/pg/', '^pg($|/)'] },
    },

    // ── ADR-0010, points 3 and 5 ─────────────────────────────────────────
    {
      name: 'api-s3-client-only-in-object-store',
      comment:
        'Every file the system writes or serves goes through the `ObjectStore` port; only its adapter in `ports/object-store` talks to the S3 client (ADR-0010, point 3).',
      severity: 'error',
      from: { path: '^apps/api/', pathNot: '^apps/api/src/ports/object-store/' },
      to: { path: ['(^|/)node_modules/@aws-sdk/', '^@aws-sdk/'] },
    },
    // ── ADR-0003, point 4; ADR-0006, point 10 ────────────────────────────
    {
      name: 'api-planner-only-in-pool-thread',
      comment:
        "On the server every planning run executes in a worker thread of the planner pool: only the pool's thread, `platform/planner-pool/planner.worker.ts`, imports the planner, and the rest of the API asks `PlannerPool`. The configuration of the planner — numbers, no search — may be read anywhere, through `@promenade/planner/config`. The tests of the pool import the planner to compare a thread with the main thread (ADR-0003, point 4; ADR-0006, point 10).",
      severity: 'error',
      from: {
        path: '^apps/api/',
        pathNot: [
          '^apps/api/src/platform/planner-pool/planner\\.worker\\.ts$',
          '^apps/api/src/platform/planner-pool/[^/]+\\.test\\.ts$',
        ],
      },
      to: {
        path: ['^packages/planner/', '^@promenade/planner($|/)'],
        pathNot: ['^packages/planner/src/config\\.ts$', '^@promenade/planner/config$'],
      },
    },
    {
      name: 'api-planner-thread-stands-alone',
      comment:
        'The thread of the planner pool is a file a thread loads by itself: it imports the planner, the verifier and `contracts`, and nothing of the API (S1.1-04).',
      severity: 'error',
      from: { path: '^apps/api/src/platform/planner-pool/planner\\.worker\\.ts$' },
      to: { path: '^apps/api/' },
    },
    {
      name: 'api-object-store-through-index',
      comment:
        'The object store is used through `ports/object-store/index.ts` — the port and its module — never through the adapter. Tests may also take the doubles of `ports/object-store/testing` (ADR-0010, point 3).',
      severity: 'error',
      from: {
        path: '^apps/api/src/',
        pathNot: ['^apps/api/src/ports/object-store/', '\\.test\\.ts$'],
      },
      to: {
        path: '^apps/api/src/ports/object-store/',
        pathNot: '^apps/api/src/ports/object-store/index\\.ts$',
      },
    },
    // ── ADR-0012 ─────────────────────────────────────────────────────────
    {
      name: 'api-workflow-library-only-in-platform-workflows',
      comment:
        'A module defines and starts durable workflows through `platform/workflows` — its registry and its starter; only that folder talks to the library beneath, so that the worker owns its tables and the library can be replaced (ADR-0012; ADR-0026, point 6).',
      severity: 'error',
      from: { path: '^apps/api/', pathNot: '^apps/api/src/platform/workflows/' },
      to: { path: ['(^|/)node_modules/@dbos-inc/', '^@dbos-inc/'] },
    },
    // ── ADR-0019 ─────────────────────────────────────────────────────────
    {
      name: 'api-firebase-only-in-identity-provider',
      comment:
        'Who a token names is asked through the `IdentityProvider` port; only its adapter in `ports/identity-provider` talks to the Firebase Admin SDK (ADR-0019).',
      severity: 'error',
      from: { path: '^apps/api/', pathNot: '^apps/api/src/ports/identity-provider/' },
      to: { path: ['(^|/)node_modules/firebase-admin/', '^firebase-admin($|/)'] },
    },
    {
      name: 'api-identity-provider-through-index',
      comment:
        'The identity provider is used through `ports/identity-provider/index.ts` — the port and its module — never through the adapter. Tests may also take the doubles of `ports/identity-provider/testing` (ADR-0019).',
      severity: 'error',
      from: {
        path: '^apps/api/src/',
        pathNot: ['^apps/api/src/ports/identity-provider/', '\\.test\\.ts$'],
      },
      to: {
        path: '^apps/api/src/ports/identity-provider/',
        pathNot: '^apps/api/src/ports/identity-provider/index\\.ts$',
      },
    },
    // ── ADR-0020, points 1 and 2 ─────────────────────────────────────────
    {
      name: 'api-notifier-only-in-notifications',
      comment:
        'A module notifies by writing an intent to the outbox of the notifications module (`NOTIFICATIONS_API`), in the transaction of its change: only that module reaches the `Notifier` port, so nothing is sent for a change that was rolled back and nothing is lost when a channel is down (ADR-0020, point 1). Tests may take the doubles of `ports/notifier/testing`.',
      severity: 'error',
      from: {
        path: '^apps/api/',
        pathNot: [
          '^apps/api/src/ports/notifier/',
          '^apps/api/src/modules/notifications/',
          '\\.test\\.ts$',
          '^apps/api/integration/',
        ],
      },
      to: { path: '^apps/api/src/ports/notifier/' },
    },
    {
      name: 'api-notifier-through-index',
      comment:
        'The notifications module uses the `Notifier` port through `ports/notifier/index.ts` — the port and its module — never through the adapter (ADR-0020, point 2).',
      severity: 'error',
      from: { path: '^apps/api/src/modules/notifications/', pathNot: '\\.test\\.ts$' },
      to: {
        path: '^apps/api/src/ports/notifier/',
        pathNot: '^apps/api/src/ports/notifier/index\\.ts$',
      },
    },
    {
      name: 'api-smtp-only-in-notifier',
      comment:
        'Only the e-mail adapter of the `Notifier` port talks to the SMTP library: a module that sent mail itself would go round the outbox (ADR-0020, points 1 and 2).',
      severity: 'error',
      from: {
        path: '^apps/api/',
        pathNot: '^apps/api/src/ports/notifier/smtp-notifier\\.adapter\\.ts$',
      },
      to: { path: ['(^|/)node_modules/nodemailer/', '^nodemailer($|/)'] },
    },
    {
      name: 'api-modules-not-to-filesystem',
      comment:
        "A module or a batch job keeps no file on the disk of the container, which is gone with the instance: what it writes goes through the `ObjectStore` port (ADR-0010, points 3 and 5). Eleven files are the exception. Five only read what came with the image or was fetched for the build: the reader of a seed (S1.1-02), the reader of the recordings of popularity kept beside a seed (S1.1-11), the reader of the extract of streets (S1.1-06), and the readers of the configuration of a city and of the requests of a run of Routes under `apps/api/data/` (S1.1-10). The sixth runs the `pmtiles` tool, which can write its cut only to a file: it uses a directory of its own under the temporary folder, reads the cut back and removes it, and keeps nothing (S1.1-06). The seventh is the cache of Source snapshots, which holds copies of what the private bucket keeps under their hashes and fills itself again from there (S1.1-10). The eighth reads the answers recorded for the Sources of the fixed town, which its Source doubles serve in the local environment, and only reads what came with the image (S1.3-03). The ninth reads the gathering file of a country, the transliteration schemes it names under `apps/api/data/`, and the decisions of the fixed town's Curator beside its fixtures, and only reads what came with the image (S1.3-04). The tenth reads the list of hosts that are no Place's own website, `apps/api/data/website-hosts.json`, and the eleventh the demo areas under `apps/api/data/demo-areas/`; each only reads what came with the image (S1.3-08, S1.11-01). Doubles under `testing/` run in tests only.",
      severity: 'error',
      from: {
        path: '^apps/api/src/(modules|jobs)/',
        pathNot: [
          '\\.test\\.ts$',
          '^apps/api/src/modules/places/internal/seed/seed-files\\.ts$',
          '^apps/api/src/modules/places/internal/popularity/recorded-popularity-file\\.ts$',
          '^apps/api/src/modules/places/internal/city-build/graph/street-extract-file\\.ts$',
          '^apps/api/src/modules/places/internal/city-build/map/pmtiles-extractor\\.ts$',
          '^apps/api/src/modules/places/internal/sources/snapshot-cache\\.ts$',
          '^apps/api/src/modules/places/internal/sources/city-files\\.ts$',
          '^apps/api/src/modules/places/internal/sources/source-recordings\\.ts$',
          '^apps/api/src/modules/places/internal/gathering/gathering-files\\.ts$',
          '^apps/api/src/modules/places/internal/websites/website-data\\.ts$',
          '^apps/api/src/modules/planning/internal/runs/run-file\\.ts$',
          '^apps/api/src/modules/places/internal/photos/demo-area-files\\.ts$',
          '^apps/api/src/modules/[a-z-]+/internal/[a-z/-]*testing/',
        ],
      },
      to: { dependencyTypes: ['core'], path: '^(node:)?fs(/promises)?$' },
    },

    // ── ADR-0005, point 2 ────────────────────────────────────────────────
    {
      name: 'packages-not-to-apps',
      comment: 'Shared packages are used by applications, never the reverse (ADR-0005, point 2).',
      severity: 'error',
      from: { path: '^packages/' },
      to: { path: '^apps/' },
    },
    {
      name: 'apps-not-to-other-apps',
      comment:
        'Applications share code through packages only; the console shares no screens with the product (ADR-0007).',
      severity: 'error',
      from: { path: '^apps/([^/]+)/' },
      to: { path: '^apps/', pathNot: '^apps/$1/' },
    },

    // ── Hygiene ──────────────────────────────────────────────────────────
    {
      name: 'no-circular',
      comment: 'A cycle of imports makes the order of initialisation an accident.',
      severity: 'error',
      from: {},
      to: { circular: true },
    },
    {
      name: 'not-to-unresolvable',
      comment:
        'An import that cannot be resolved cannot be checked by the rules above. Is the dependency declared in the package.json of this package?',
      severity: 'error',
      from: {},
      to: { couldNotResolve: true },
    },
  ],

  options: {
    doNotFollow: { path: ['node_modules'] },
    exclude: {
      path: [
        '(^|/)node_modules/',
        '(^|/)dist/',
        '(^|/)\\.expo/',
        '^tools/architecture-tests/fixtures/',
      ],
    },
    // Read imports as they are written, including type-only ones: a type
    // imported from the planner is also shared code.
    tsPreCompilationDeps: true,
    enhancedResolveOptions: {
      // Resolve workspace packages to their sources, as the type checker does.
      conditionNames: ['@promenade/source', 'import', 'require', 'node', 'default', 'types'],
      exportsFields: ['exports'],
      mainFields: ['module', 'main', 'types', 'typings'],
      extensions: ['.ts', '.tsx', '.d.ts', '.js', '.mjs', '.cjs', '.jsx', '.json'],
    },
    reporterOptions: {
      text: { highlightFocused: true },
    },
  },
};
