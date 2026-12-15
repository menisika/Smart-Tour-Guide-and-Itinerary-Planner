# Development guide

How the repository is put together and how to work in it. The decisions behind it are in the [Architecture Decision Records](adr/README.md); this page is about the mechanics. For a first start, read the [README](../README.md).

## Contents

- [Layout](#layout)
- [TypeScript conventions](#typescript-conventions)
- [The rules and how each one fails](#the-rules-and-how-each-one-fails)
- [The description of a planning problem](#the-description-of-a-planning-problem)
- [The base of Places and walking times](#the-base-of-places-and-walking-times)
- [The trigger rules](#the-trigger-rules)
- [The planner](#the-planner)
- [The Party](#the-party)
- [The planner on both engines](#the-planner-on-both-engines)
- [Modules of the API](#modules-of-the-api)
- [The hourly tick and the jobs it launches](#the-hourly-tick-and-the-jobs-it-launches)
- [Notifications: the outbox and its channels](#notifications-the-outbox-and-its-channels)
- [Durable workflows and the worker](#durable-workflows-and-the-worker)
- [The boundary of the API](#the-boundary-of-the-api)
- [Who is asking](#who-is-asking)
- [The limits of requests](#the-limits-of-requests)
- [The journal and saved Routes](#the-journal-and-saved-routes)
- [Files: the object store](#files-the-object-store)
- [Schema migrations](#schema-migrations)
- [Integration tests](#integration-tests)
- [Recorded responses](#recorded-responses)
- [The container image](#the-container-image)
- [The local environment](#the-local-environment)
- [The show's environment](#the-shows-environment)
- [Running parts from sources](#running-parts-from-sources)
- [The application on a phone](#the-application-on-a-phone)
- [The design system in code](#the-design-system-in-code)

## Layout

```
.claude/
  agents/     who builds a step of the work plan, and who reviews the screens of a stage at its gate
  skills/     the procedures of the work plan: run a batch of steps, close a stage at its gate, build a screen, review a stage's screens
apps/
  api/        NestJS modular monolith; also the worker, the batch jobs and the migrations
  mobile/     Expo application: iOS, Android and the public web
  console/    internal console, a separate React application
packages/
  contracts/  schemas and types shared by the API and every client
  planner/    the deterministic planner               — integers only
  verifier/   the independent verifier of Routes      — integers only, may not import the planner
  routing/    travel times as precomputed integers    — integers only
  geo/        what computes with coordinates: nodes of a graph, snapping, walking lines — kept out of the three above
  triggers/   trigger rules of an Outing as a pure function
  i18n/       interface texts, Russian and English
tools/
  eslint-plugin/        the lint rules of the repository: `promenade/no-floating-point`, `tokens-only`, `no-literal-text`
  architecture-tests/   proves that each rule fails on a deliberate violation
  engine-parity/        runs a corpus of planning requests on Node.js and on Hermes and compares the bytes
  planner-suites/       the suites that gate every change of the planner: acceptance, reproducibility, broken planners
  handover-check/       prepares the check of a handed-over Route on the phones: a test Route, and its links and files on a page in the local bucket
docker/       configuration of the local stand-ins for cloud services, the hourly call of the local scheduler (`docker/cron`), and the show's environment (`docker/show`)
infra/        Terraform: providers pinned, no resources
scripts/      the smoke test of the local environment; the check of the work plan; the show's environment (`show.mjs`)
```

`spikes/` is not part of the workspace: it is a standalone experiment with its own `package.json`.

## TypeScript conventions

**One strict configuration.** Every package extends [`tsconfig.base.json`](../tsconfig.base.json): `strict` plus `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride` and the unused-code checks. The mobile application extends Expo's base configuration and adds the same strictness.

**Relative imports carry the `.ts` extension.**

```ts
import { planRoute } from './plan-route.ts';
```

This is what Node.js expects when it runs TypeScript directly; `tsc` rewrites the extension to `.js` in `dist` (`rewriteRelativeImportExtensions`). The Expo application is the exception: Metro resolves extensions itself, and its imports are written without them, as in every Expo project.

**Workspace packages are consumed in two ways**, chosen by an export condition in each package's `package.json`:

```json
"exports": {
  ".": {
    "@promenade/source": "./src/index.ts",
    "types": "./dist/index.d.ts",
    "default": "./dist/index.js"
  }
}
```

- The type checker, ESLint, Vitest, Vite and dependency-cruiser are told about the `@promenade/source` condition and read the **sources**. That is why `pnpm lint` and `pnpm test` work on a fresh clone, with nothing built.
- Node.js at run time and Metro know nothing of that condition and load **`dist`**. `pnpm build` produces it.

**Shared packages hold erasable TypeScript only** (`erasableSyntaxOnly`): no enums, no namespaces, no parameter properties. They get no ambient types either — neither Node.js nor the DOM — because the same code runs on a phone.

**The API is an ES module project** (`"type": "module"`), as NestJS 12 generates it, with decorator metadata switched on.

## The rules and how each one fails

Sixteen rules are enforced by tools, and each has tests that feed it a deliberate violation.

| Rule                                                                                                                                                                            | Decision                              | Enforced by                                                                                                                                                                                                                                    | Proven by                                                                                                                     |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| The verifier may not import the planner — directly, by package name, or through another package                                                                                 | ADR-0006, point 7                     | `.dependency-cruiser.cjs`: `verifier-not-to-planner`, `verifier-only-on-contracts`; ESLint `no-restricted-imports` for the message in the editor; `packages/verifier/package.json` does not declare the planner, so pnpm does not even link it | `tools/architecture-tests/src/import-boundaries.test.ts`, `lint-rules.test.ts`, `manifests.test.ts`                           |
| No floating-point code in `planner`, `verifier`, `routing` and the planning files of `contracts`                                                                                | ADR-0006, point 2                     | ESLint rule `promenade/no-floating-point` (`tools/eslint-plugin`), with inline disabling switched off for those files                                                                                                                          | `tools/eslint-plugin/src/rules/no-floating-point.test.js`, `tools/architecture-tests/src/lint-rules.test.ts`                  |
| The test-only generators of `contracts` are imported by tests and tools only                                                                                                    | ADR-0006, point 7                     | `.dependency-cruiser.cjs`: `testing-entry-only-from-tests`; the entry point `@promenade/contracts/testing` has no build in `dist`, so Node.js cannot load it at run time                                                                       | `tools/architecture-tests/src/import-boundaries.test.ts`                                                                      |
| A module of the API is used only through its `index.ts`                                                                                                                         | ADR-0003, point 5                     | `.dependency-cruiser.cjs`: `api-module-internals`, `api-module-internals-from-outside`, `api-platform-not-to-modules`                                                                                                                          | `tools/architecture-tests/src/import-boundaries.test.ts`                                                                      |
| A module of the API reads and writes only the tables of its own Postgres schema, and sends SQL only through `platform/database`                                                 | ADR-0003, point 5                     | `tools/architecture-tests/src/sql/module-queries.ts` reads every `sql` template of every module with PostgreSQL's own parser; `.dependency-cruiser.cjs`: `api-modules-database-through-index`, `api-modules-not-to-pg`                         | `tools/architecture-tests/src/schema-ownership.test.ts`, `import-boundaries.test.ts`                                          |
| A migration touches only the schema of the module it is named for, only adds, and can be applied twice                                                                          | ADR-0026, points 2 and 5              | `tools/architecture-tests/src/sql/migration-rules.ts`, with the same parser                                                                                                                                                                    | `tools/architecture-tests/src/schema-ownership.test.ts`; against a real database, `apps/api/integration/migrations.test.ts`   |
| Every file the API writes or serves goes through the `ObjectStore` port                                                                                                         | ADR-0010, points 3 and 5              | `.dependency-cruiser.cjs`: `api-s3-client-only-in-object-store`, `api-object-store-through-index`, `api-modules-not-to-filesystem`                                                                                                             | `tools/architecture-tests/src/import-boundaries.test.ts`                                                                      |
| Screens take colour, type and spacing from the tokens of the design system only                                                                                                 | `S1.0-07`, `NFR-24`                   | ESLint rule `promenade/tokens-only` (`tools/eslint-plugin`) over `apps/mobile/src` and `apps/console/src`; stylelint (`stylelint.config.mjs`) over the console's style sheets                                                                  | `tools/eslint-plugin/src/rules/tokens-only.test.js`, `tools/architecture-tests/src/lint-rules.test.ts`, `style-rules.test.ts` |
| Screens render no text that is written out in the code: every text comes from the catalogue of `packages/i18n`                                                                  | `S1.1-08`, `I18N-1`                   | ESLint rule `promenade/no-literal-text` (`tools/eslint-plugin`) over `apps/mobile/src` and `apps/console/src`; the specimens of the components pages, generated files and tests are exempt                                                     | `tools/eslint-plugin/src/rules/no-literal-text.test.js`, `tools/architecture-tests/src/lint-rules.test.ts`                    |
| On the server the planner runs only in a thread of the planner pool; the rest of the API asks the pool                                                                          | ADR-0003, point 4; ADR-0006, point 10 | `.dependency-cruiser.cjs`: `api-planner-only-in-pool-thread`, `api-planner-thread-stands-alone`                                                                                                                                                | `tools/architecture-tests/src/import-boundaries.test.ts`                                                                      |
| No coordinate enters `planner`, `verifier` or `routing`: the package that computes with coordinates, `geo`, is kept out of all three                                            | ADR-0006, point 2; ADR-0009           | `.dependency-cruiser.cjs`: `integer-packages-not-to-geo`                                                                                                                                                                                       | `tools/architecture-tests/src/import-boundaries.test.ts`                                                                      |
| A token is verified through the `IdentityProvider` port only: nothing but its adapter talks to the Firebase SDK                                                                 | ADR-0019                              | `.dependency-cruiser.cjs`: `api-firebase-only-in-identity-provider`, `api-identity-provider-through-index`                                                                                                                                     | `tools/architecture-tests/src/import-boundaries.test.ts`                                                                      |
| What is generated from the design system is current                                                                                                                             | `S1.0-07`                             | `pnpm lint:design` compares every generated file with what `design/system` gives now                                                                                                                                                           | `pnpm lint:design` itself: change a token and it fails until `pnpm design:build`                                              |
| No module starts a timer or an interval in the API process: no `setInterval`, no `setImmediate`, no `node:timers`, and a `setTimeout` only where it bounds work already started | ADR-0024, rules 1 and 2               | `tools/architecture-tests/src/runtime-rules.ts`, with the files a bounding `setTimeout` is allowed in and why                                                                                                                                  | `tools/architecture-tests/src/runtime-rules.test.ts`                                                                          |
| Every port of `apps/api/src/ports` has a fault-injecting double registered, or names the step that brings it                                                                    | ADR-0027, point 6                     | `apps/api/src/ports/fault-doubles.ts`, read by `tools/architecture-tests/src/runtime-rules.ts`                                                                                                                                                 | `tools/architecture-tests/src/runtime-rules.test.ts`                                                                          |
| A module notifies by writing an intent to the outbox of the notifications module: only that module reaches the `Notifier` port, and only its e-mail adapter the SMTP library    | ADR-0020, points 1 and 2              | `.dependency-cruiser.cjs`: `api-notifier-only-in-notifications`, `api-notifier-through-index`, `api-smtp-only-in-notifier`                                                                                                                     | `tools/architecture-tests/src/import-boundaries.test.ts`                                                                      |

`pnpm lint` runs the rules over the repository; `pnpm test` runs the proofs.

### What `promenade/no-floating-point` reports

- a numeric literal with a decimal point or an exponent, or one that is not a safe integer: `0.5`, `1e3`, `9007199254740993`;
- every use of `Math` outside the list `abs`, `ceil`, `clz32`, `floor`, `imul`, `max`, `min`, `round`, `sign`, `trunc` — so `Math.sin`, `Math.sqrt`, `Math.pow`, `Math.random`, `Math.PI`, and also `Math[name]`, `const { sin } = Math` and `const M = Math`, which would hide what is used;
- `**` and `**=`;
- a division that is not rounded at once: write `Math.trunc(a / b)`, `Math.floor(a / b)`, `Math.ceil(a / b)` or `Math.round(a / b)`; `/=` is always reported;
- `parseFloat`, `Number.parseFloat`, `Number.EPSILON`, `Number.MAX_VALUE`, `Number.MIN_VALUE`, and the `Float16Array`, `Float32Array` and `Float64Array` types.

Division and `**` go beyond the letter of ADR-0006, which names floating-point numbers and transcendental functions. They are included because a bare division is how a float appears in integer code without a single float literal. The rule does not apply to test files.

It cannot see a float that arrives from outside as a value; the inputs of these packages are integers by contract.

### Seeing a rule fail by hand

Each command adds a violating file, runs the check, and removes the file.

A float in the planner:

```bash
echo 'export const weight = Math.sqrt(0.5);' > packages/planner/src/tmp-violation.ts; pnpm lint:eslint; rm packages/planner/src/tmp-violation.ts
```

The verifier importing the planner:

```bash
echo "export { planRoute } from '../../planner/src/index.ts';" > packages/verifier/src/tmp-violation.ts; pnpm lint:boundaries; rm packages/verifier/src/tmp-violation.ts
```

A colour written out in a screen:

```bash
echo "export const style = { backgroundColor: '#19d36b', padding: 16 };" > apps/mobile/src/screens/tmp-violation.ts; pnpm lint:eslint; rm apps/mobile/src/screens/tmp-violation.ts
```

A colour written out in a style sheet of the console:

```bash
echo ".tmp { color: #19d36b; padding: 12px; }" > apps/console/src/ui/styles/tmp-violation.css; pnpm lint:styles; rm apps/console/src/ui/styles/tmp-violation.css
```

One module of the API reaching into another:

```bash
echo "export { PlacesService } from '../../places/internal/places.service.ts';" > apps/api/src/modules/planning/internal/tmp-violation.ts; pnpm lint:boundaries; rm apps/api/src/modules/planning/internal/tmp-violation.ts
```

A migration of one module altering the table of another:

```bash
echo 'ALTER TABLE places.place ADD COLUMN IF NOT EXISTS rank integer;' > apps/api/migrations/20991231000000000_planning_tmp-violation.sql; pnpm test; rm apps/api/migrations/20991231000000000_planning_tmp-violation.sql
```

## The description of a planning problem

`packages/contracts` holds what the planner and the verifier are both written against, in three files:

| File                    | Holds                                                                                                                                        |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/planning.ts`       | the planning problem and its answer as zod schemas with their types, the closed list of violation codes, the error codes of the planning API |
| `src/planning-rules.ts` | what both sides must compute the same way — the fixed-point scale, the numbering of nodes, the rounding of pace; it imports nothing          |
| `src/planning-wire.ts`  | the Route request and its answer as they travel; the only planning shape that may hold a coordinate                                          |

All three are under `promenade/no-floating-point`. A problem is integers only: instants in whole seconds since the Unix epoch, durations in seconds, scores in fixed point (`SCORE_SCALE`), and travel times as a matrix among the start (index 0), the finish (index 1) and the candidates, with `null` for "no path".

`@promenade/contracts/testing` is a second entry point with fast-check generators of problems, answers and wire requests, shared by the suites of the planner and the verifier. It is published as sources only — a test or a tool can import it, shipped code cannot. `samplePlanningProblems(seed, count)` gives the same problems for the same seed.

## The base of Places and walking times

`packages/contracts/src/places.ts` holds what the `places` module offers of the base: regions, cities and areas, the kinds of Place with their role in a Route, names per language, Access Rules, and the Place itself. `src/themes.ts` holds the working list of themes. A city, a kind and a theme are identifiers — open strings — everywhere they are stored or sent; the lists in `contracts` are data, and neither code nor a test names a real city.

The tables are those of schema `places`, written and read by `PlacesBase` (`apps/api/src/modules/places/internal/base`):

- **A Place** has an identifier of our own from a sequence, so it is issued once and never reused. It lies in a region always and in a city when there is one; an area may lie outside every city.
- **Names** are rows, one per Place and language, with the mark of how each was obtained; at most one is the local name. **Themes** are rows too, one per Place and theme, with a fixed-point score. A new language or a new theme is a new row.
- **Where an attribute came from** (`PLC-1`) is a pair of columns beside it, `<attribute>_set_by` and `<attribute>_confirmed_by`: references to `places.change_record`, the record that set the value and the one that last confirmed it. Change records fill them (S1.3-04, below); a Place loaded from a seed and never gathered has none.
- **Closed lists** — statuses, Travel Modes, origins of a name, confidences of hours — are `CHECK` constraints that repeat the lists of `contracts`, and the suite of the module loops over each list, so a drift fails a test. Widening one later is a constraint added by a migration, which the migration check refuses today: teach it then, with a fixture.
- **A region is named** in every language of its country (`places.region_name`, S1.3-08, closing the proposal of S1.1-01), as cities and areas are: the console counts the Places of a country and of a region under these names. The names come with the region's data — the `regions` of a country's gathering file, of a seed or of a city file — and a language they leave out is the local name romanised by the country's own scheme (`base/region-names.ts`, the schemes of the gathering file), or written as it is where no scheme reaches; a region its data names in no language stays unnamed. A real country's gathering file takes them from the tags of the map's boundary relations when it is written (S1.3-12); the fixed town's invented regions are named in its seed and its gathering file. A region the base held before takes the names it lacks the next time its data is loaded.
- **The names of the cities and countries whose data is loaded** are data: `apps/api/fixtures/names-kept-out-of-code.json`. `city-is-data.test.ts` searches the module's sources and the migrations for each of them. Whoever loads a city adds its names there.

Three parts of the module stand on these tables, each behind an interface of `places.api.ts`:

- **The tree of Territories** (`TerritoriesApi`, `internal/territories`). `assignParents` gives every Place of a city its parent: the smallest Territory whose boundary covers it whole, equal areas ordered by identifier, so the result is always a tree. A Territory with no Entrance is listed for the Curator and treated as open on all sides. `combinedAccessRules` gives the levels that bind a Place — itself, then each Territory above it — with the known prices added up per currency and a ticket required when any level requires one; a level that states no rules counts as unknown. A nested Place marked manual is no stop and stays in the base.
- **The calendar and the hours** (`HoursApi`, `internal/hours`). The opening hours of a Place and of every Territory above it are resolved into absolute intervals over a horizon, in the city's time zone whatever the zone of the process, and intersected down the tree. The parser is `opening_hours`; it reads the clock of the process, so it is run against a date whose local clock is UTC. A rule that names public holidays is rewritten per day from the city's own calendar before it is parsed — the parser's built-in table never decides. Hours the parser cannot read, sun times and school holidays stay unknown, never guessed. Unknown hours raise the warning of `RTE-13` only at a Place visited inside.
- **The seed** (`SeedApi`, `internal/seed`). A town written as data — one JSON file per table, in the format of `internal/seed-format.ts` — is loaded straight into the base, into an empty place and never merged. The fixed town of the local environment is `apps/api/fixtures/small-fixed-city`, with what the base must make of it beside it in `expected.json`; its README says what each Place is there for.

The suites of the module run against a real Postgres in `pnpm test:integration` (`apps/api/integration/places.test.ts`, `territories.test.ts`, `hours.test.ts`, `seed.test.ts`); the last loads the fixed town, computes the parents and resolves the hours, all three parts together.

Walking times come from two binary files of a city version, written when city data is built (`S1.1-06`) and read by `packages/routing`, on the server and on the device. `packages/routing` holds the one reader and the one writer of both (`readGraph`, `writeGraph`, `readMatrix`, `writeMatrix`), and `computeSparseMatrix`, so that the layout and the search are defined once. Both files are little-endian, every section starts at a multiple of four bytes with nothing after the last one, and neither holds a coordinate: a node is an index and a Place is an index. Where the nodes are on the ground is a file of its own beside the graph, outside `routing`.

`createRouting` gives the two ports of ADR-0009 — travel times and paths — which take the Travel Mode and answer "mode not available" for bicycle and car. `pnpm --filter @promenade/routing benchmark` prints the time of a search over a generated graph of the size of a large city's.

**Units.** An edge costs whole **deciseconds** of walking at normal pace. A path is summed in deciseconds and turned into whole seconds once, at its end, rounded up — so a time between two Places is not the sum of dozens of rounded seconds, and a plan never promises less time than the walk needs. Everything the ports answer is whole seconds at normal pace; pace is applied by the one rule of `contracts`, `secondsAtPace`, which `timeAtPace` of `routing` calls for a caller that needs a paced time.

### The version of a city

`job city-build <city>` builds an immutable version of a city's data from what the base holds and publishes it (ADR-0010, point 4; `internal/city-version`):

1. **The Places.** The parents are computed and the hours resolved for a horizon of fourteen days from the day of the build. A version holds routable Places only: no hidden Place, no nested Place that is no stop, no Place closed for good. A Venue a Curator has not selected is held as a Break option only (`breakOnly`), never as a stop (`PLC-6`). Each carries its role by kind, its resolved intervals with the confidence of its own hours, the flags the Dealbreakers read, theme scores — the base's where it has them, otherwise a deterministic fallback from the kind and the tags (`fallback-rules.ts`, a versioned table of starting values) —, its category from its tags (`categoryOf` in `extract-rules.ts`: `museum`, `worship`, `memorial`, `mural`, `sculpture`, `building`, `garden` and the like, `null` where the tags say no more than the kind), over which the planner counts monotony, and `unknownPopularity` where no Source of popularity knows it (S1.1-11).
2. **The network** (`internal/city-build/graph`). The streets of a city made from its extract come from the extract it records (below); the fixed town records the extract its map Source's double keeps (below, "The Sources"), so its streets come from the snapshot of the map Source too; a city that records none takes them from an extract in the JSON form of OpenStreetMap, named by `CITY_STREETS_SOURCE`. The walkability rules keep what can be walked; the graph is cut with the margin stored on the city, and its largest connected part is kept. A Place stands at a node of its own, joined to the nearest street node by the straight walk between them, so a time between two Places counts the way from the street to the door. Costs come from the length of a stretch at 1 250 millimetres a second — a setting. The matrix is computed with the search of `routing`, with a cut-off of 45 minutes; a Place that reaches no other is listed, never dropped.
3. **The map** (`internal/city-build/map`). The city's area with its margin is cut from the archive that `CITY_MAP_SOURCE` names — an address or a path; replacing the source of the map is changing that value — with the `pmtiles` tool, which the image carries at a pinned version with a checked hash (`PMTILES_BIN` names it elsewhere). A cut that draws nothing of the city is refused. The archive goes into the public bucket and is read by range requests, with no tile server.
4. **The manifest** lists every blob by the hash of its content, names the inputs the city records (the extract, the seed and the build of the map, by their snapshots and hashes) and the configuration and Sources of its popularity, and its identifier is the hash of the rest of it: the same inputs give the same identifier and the same bytes, and any other input gives another version. Versions are rows of `places.city_version` that never change; publishing moves one pointer per city (`places.published_city_version`). Blobs lie under `city-versions/` — the map in the public bucket, the rest in the private one — and every blob read back is checked against its hash.

**Parts made once.** Each version keeps, beside its manifest, a key of what each part was made from (`places.city_version.part_keys`): for the network of each Travel Mode, the city's ground and margin, what its streets are read from — the snapshot of the extract it records, or the hash of a file —, the Places with their points in their order, the cut-off and the builder's settings; for the map, the area cut and the source its address pins. A build whose key of a part is the one of the version it follows takes that part's files from it instead of making them again: a change of hours alone builds no graph and cuts no map, and a map whose pinned daily build is gone upstream is never asked for again while nothing it is cut for has changed. How the pin moves when the map itself changes stays the owner's open proposal of S1.1-06.

**The daily refresh** (`internal/refresh`; ADR-0029, points 2 and 7; ADR-0031, point 9). The hourly tick launches `job city-refresh` once a day. For each city with a published version it resolves the Places over a horizon from today and compares them with the version in force by what the planner reads (`planner-reads.ts`):

- a Place that is in one and not in the other — closed for good, hidden, merged, a new one;
- anything else the version holds of a Place: status, kind, visit, names, flags, scores, popularity, point;
- its intervals, **day by day of the new horizon**, against what the version in force answers for that day: its intervals inside its horizon, and beyond it its weekly pattern, moved by whole weeks of 604 800 seconds — as a request for a day beyond the horizon is answered today (`weeklyShiftSeconds` of planning). So a horizon that only moved, over a base where nothing changed, differs in nothing; a public holiday or a dated rule entering the horizon does, and so does a change of the clocks the pattern of whole weeks does not follow.

Nothing differs and no part's key changed: the version in force stays, and nothing is built, cut or written. Otherwise a version is built that reuses every part whose key is unchanged; if what came out differs from the version in force in nothing the planner or a person sees — the same streets in another extract give the same graph — it is not published either. A closure applied today therefore reaches Routes by tomorrow.

**The versions kept.** After the refresh of a city, its versions that nothing refers to and that are not published are removed (`version-retention.ts`): the row stays, marked `removed_at`, so that what names it still reads, and each of its files leaves the bucket only when no kept version of any city lists it. A version is referred to while a saved Route version, a copy, an edit the server computed and keeps for a device (`planning.route_edit`), or the stored request of a Route Page names it — the planning module answers that (`ROUTE_VERSION_REFERENCES`, `CityVersionReferrers`), and the job hands its answer over. A Route only offered keeps nothing. The retention of snapshots counts the inputs of kept versions only.

Planning reads a version through `PlacesApi.publishedCity`, and an earlier one through `PlacesApi.cityVersion` — fetched once and kept by version, a few at most, since its files never change. A client reads three public endpoints: the cities with their areas, the address of a city's map, and the Places near a point — the point travels in the body, so that no coordinate is left in a log of requests.

**The fixed town** is `apps/api/fixtures/small-fixed-city`: the seed, the hand-drawn streets (`streets/`, with a sketch), the doubles of its Sources (`sources/`) and, in `fixtures/map-archives`, an archive drawn from those streets, which a test redraws and compares on every run. Its README says what each Place is there for. `job fixed-city` puts it on its feet the way a real city is put (S1.3-04): it loads the town's frame — its regions, calendar, city and areas, from `FIXED_CITY_SEED_DIR` — unless the town is there, gathers and matches its Places from the doubles of its Sources (below, "Change records, matching and the gathering"; `FIXED_CITY_GATHERING`, the gathering file of its invented country, and `FIXED_CITY_SOURCES`, the answers its doubles serve), writes its Curator's decisions through the Curator's path (`FIXED_CITY_DECISIONS`), composes its popularity from what its Sources are recorded to say in `seed/popularity/` — one file per Source, naming Places by their local name and kind, since the town reaches no network (`PopularityApi.replayCity`) —, seeds its Key Places from it (below, "The console of Places") and publishes its version; `compose.yaml` names the paths, which are read from the application's folder in the image. The extract its map Source keeps is the town's streets input, so its graph and matrix are byte for byte those the hand-drawn streets give (`town-sources.test.ts`; `integration/fixed-town-version.test.ts`). Run again, it changes nothing in the base and publishes the same version. The smoke test asks for the published town, its Places and the first bytes of its map, and does not start against an environment that publishes another city.

### A city from the extract of its country

`job city-from-extract <city> [<first day>]` makes a real city and publishes its version (S1.1-10; ADR-0031, point 16; `internal/sources`). Everything that tells one city from another is data, in `apps/api/data/cities/<city>.json`: the relation of the map that is its boundary, the margin of its graph, its time zone, its calendar of public holidays and moved working days with the documents they are taken from, its languages, the level of the map's divisions that are its areas, the currency of a free entry, the words that make a street an embankment, and the dated addresses of the extract and of the map build it is made from. A new city is a new file; the code names none.

1. **Fetch.** The extract the file names is fetched once and kept in the private bucket under its hash, at `sources/<Source>/<SHA-256>.pbf`, with a record in `places.source_snapshot`. A dated extract that is kept is that extract: the Source is not asked again, and need not still offer it. Otherwise the Source's checksum file is read first — when it names a kept snapshot, nothing else is fetched — and a download is kept only when it matches that checksum.
2. **Seed.** DuckDB reads the extract with its spatial extension: the Places of the base kinds with their names in the city's languages, their tags and hours; the Territories with their boundaries and Entrances; the areas with their names. A building that only its Wikidata item makes notable is no sight when its tags put it to work or make it a home — an office, a ministry, an embassy, an institute, a school, a clinic, a shop, a station, a plant, a sports hall, flats (`isWorkingNotableBuilding`); a protected one (`heritage`) stays a sight. An object that repeats a Place of its kind — the same Wikidata item within 250 m, or a name in common within 30 m — is left out, a Territory kept before a point (`repeats.ts`). The job prints how many of each it passed over. The seed is one JSON document, kept in the private bucket under its hash like the extract.
3. **Load.** The seed is loaded into the base — into an empty place, never merged: a city the base holds from another seed is refused, and nothing is changed. In the same unit of work the city records what it is made from in `places.city_input`: the extract, the seed and the build of the map. The build takes its streets from the extract it records, and its map from the build it records.
4. **Popularity** of the open base, then **the build** of the version, as `job city-build` builds it. The manifest names the three inputs by their identifiers and hashes.

Run again on the same extract and file, the job asks the Source nothing, reads the same seed, loads nothing and publishes the same version under the same identifier.

**The cache.** `SOURCE_CACHE_DIR` (in compose, the volume `source-cache`) holds copies of what the bucket keeps, at the keys of their objects, and nothing else: a missing or altered copy is fetched again from the bucket, never from the Source. Removing the folder loses nothing.

**What it downloads.** For the first city, from services that need no account:

| What                                   | From                               | Size                         | When                                                                                 |
| -------------------------------------- | ---------------------------------- | ---------------------------- | ------------------------------------------------------------------------------------ |
| The extract of the country, `.osm.pbf` | Geofabrik, `download.geofabrik.de` | 353 MB                       | the first run on a dated extract                                                     |
| Its MD5 checksum                       | the same                           | 57 bytes                     | the first run on a dated extract                                                     |
| The spatial extension of DuckDB        | `extensions.duckdb.org`, signed    | 32 MB compressed             | the first run outside the image only; the image carries it in `DUCKDB_EXTENSION_DIR` |
| Byte ranges of the map build           | Protomaps, `build.protomaps.com`   | a few MB of a 140 GB archive | every build of the map                                                               |
| What the Sources of popularity read    | see "Popularity"                   |                              | every run                                                                            |

Every request goes through the client of every Source (below) and names the client by `SOURCES_USER_AGENT` only — by default the project and the address of its repository, nothing personal (ADR-0030, point 6). An address never carries a key or a token; one that does is refused before anything is sent.

**How long it takes**, measured on 3 December 2026 on the owner's machine with the pinned extract of 1 December 2026 (6 561 Places, 110 Territories, 304 Entrances, 9 areas): the first run took 13½ minutes with at most 2.8 GB of memory — the download of the extract 250 s, reading the seed 25 s, loading it 1 s, popularity 322 s (most of it the download of QRank), the build 214 s. Run again on the same extract it took 3½ minutes and fetched and loaded nothing: reading the seed 21 s, popularity 47 s, the build 138 s, and the same version.

```bash
docker compose run --rm job city-from-extract <city>
```

The extract and the map build are pinned by date in the city's file, and neither stays online for long: Geofabrik takes a daily extract down after about nine days (it keeps the one of 1 January for the year), and Protomaps keeps the daily builds of the last seven days. A kept extract does not need its Source any more; the map is cut from the build at every build of a version, so a city whose map build is gone is moved to a newer one — its address and date in the file — which makes a new version.

### Popularity

Every Place of a version carries a popularity, an integer from 0 to 10 000 (ADR-0015, point 7; `internal/popularity`). It is a composite of Sources, each a connector behind one port (`popularity-source.ts`), refreshed by `city-from-extract` before the build and read by the build through `PopularityApi`.

| Source                | Family       | What it reads                                                                                                                              | Kept as                                                                                                 |
| --------------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------- |
| `qrank`               | attention    | the views of a Place's Wikidata item over 52 weeks, across the Wikimedia projects: [QRank](https://qrank.toolforge.org), CC0, about 126 MB | the file, in the private bucket under its hash; fetched again only when its `Last-Modified` day changes |
| `wikidata-heritage`   | significance | the heritage category: the third character of the state register code (`P632`), or the World Heritage designation (`P1435`)                | the answers of Wikidata, one document per run                                                           |
| `wikidata-languages`  | significance | the number of languages of Wikipedia a Place's item has an article in                                                                      | the same                                                                                                |
| `wikivoyage-listings` | significance | the listings in the city's guide in Wikivoyage and its sub-pages, matched by item, or by name within 50 m                                  | the wikitext read, one document per run                                                                 |
| `osm-tags`            | significance | `tourism=attraction` in the base's tags                                                                                                    | nothing: the base holds it                                                                              |

**One number.** A count becomes its percentile among the Places of the city in the same kind group. Attention is the weighted mean of the attention Sources that know the Place, drawn towards the prior; significance is the strongest marker; the two are joined as `1 − (1 − attention) × (1 − s × significance)`. A Place a Source does not have is unknown to it, unless the configuration says the Source covers its kind and area — QRank does, so an item without a row counts as the least popular, while a Place without an item stays unknown.

**The configuration** is rows of `places.popularity_config`, one in force; a change is a new row (`adoptConfig`), never an edit. The first run writes the starting row, `open-base-1`, with the values the owner approved on 3 December 2026 — the prior 0.25, `k` 0.25, `s` 0.6; heritage category 0 or 1 worth 1.0, 2 worth 0.8, 3 worth 0.5; a Wikivoyage listing 0.7; `tourism=attraction` 0.5; the number of languages as its percentile times 0.8 — until they are calibrated on Places the owner has judged.

**What is kept.** Every observation, with its Source, record, period, snapshot, how it was matched and its licence class: `places.popularity_observation` for an open Source, `places.restricted_popularity_observation` for a restricted one, which `removeRestrictedSource` empties Source by Source. Every run, with the configuration and Sources it used, and every Place's composite with the part each Source gave (`places.popularity_run`, `places.place_popularity`). The version carries the integer only, and its manifest names the configuration and the snapshots.

**A Place no Source knows** has the prior, which says nothing of it: the version marks it `unknownPopularity`, and the planner ranks only the Places some Source knows and puts it in the middle (ADR-0015, point 7). The first city gets the marks from `job city-build` alone, from what its last run kept.

**When a Source fails**, the run goes on without it and the report says which; when every Source fails, the values of the last run stay in force (`NFR-11`).

**The rules of Wikimedia.** Requests go through the client of every Source (below): one at a time with `SOURCES_USER_AGENT`, within the stated limit, Wikidata asked for 50 items a batch with `maxlag`, and an answer of "maxlag", 429 or 503 repeated after its `Retry-After`, a few times at most, before the Source counts as unavailable.

**On the connector framework.** Every Source of popularity runs as every Source runs (below): what it says of the Places of a city becomes records — each with its Source, the name of its licence (`CC0-1.0` for QRank and Wikidata, `CC-BY-SA-4.0` for Wikivoyage, `ODbL-1.0` for the tags of the map) and the snapshot it was read from — kept as one snapshot per run, and the run leaves one line in the ledger with the city as its area. A run that fails there, the Source's or the object store's, is a Source that failed: its last reading stays in force.

### The Sources on one connector framework

The map, Wikidata and the Sources of popularity are read by one connector each, on one framework (S1.3-03; ADR-0030, points 5, 6, 10; `internal/sources`).

- **A connector** (`source-connector.ts`) fetches what its Source holds for an area — the country, a region, a city: an identifier and a boundary — and gives typed records (`source-records.ts`): an object of the map, a Wikidata item, what a Source of popularity says of a Place. Every record carries its Source, its licence by name and class, and its retrieval reference: the address it was read at, the dated extract and its full copy, or its revision at the Source, and the day it was read.
- **A run** (`source-runs.ts`) hands the connector the records of the snapshot in force, lets it fetch within the time a run is allowed (six hours), keeps the records as one filtered snapshot in the private bucket — canonical JSON, so the same records are the same snapshot — counts the records added, altered and removed by what they say and not by when they were read, and writes one line in the ledger. A full copy is kept only of what cannot be fetched again identically: the dated extract of the map, the weekly file of QRank. Whatever fails before the line — the Source, its time, the object store — writes a line of failure, and **the last snapshot stays in force** (`NFR-11`). A snapshot in force that cannot be read for good — its object gone from the bucket, or not a document of records — is taken for none: the run fetches in full, counts every record as added, and its line says why in `previous_unreadable`. A store that is only down for now fails the run, and the next run reads the snapshot in force again.
- **The ledger of runs** (`places.source_run`, `SourceLedger`): Source, licence, area, records fetched, added, altered and removed, matched and unmatched, requests sent, throttled and failed, the snapshot produced and the full copies read, or the failure. A line is written once; matching fills its matched and unmatched records once, after the run (`recordMatching`). The snapshot in force for a Source and an area is that of its last line that succeeded.
- **Retention** (`snapshot-retention.ts`): after a run that succeeded, the snapshots its Source's runs produced or read are removed unless the last three runs that succeeded over an area name them, a city version names them among its inputs or the Sources of its popularity, or a city records them as an input. The object leaves the bucket; the record stays, marked `removed_at`, so the ledger and the observations that name it still read. A snapshot the ledger never named — a seed — is not the rule's.
- **The client of every Source** (`source-client.ts`) — the Wikimedia client of S1.1-10, made general. It names the client by `SOURCES_USER_AGENT` and nothing else, sends one request at a time, spaces the requests of a Source by the limit it states (`STATED_SOURCE_LIMITS`; Sources behind one limit share a group), repeats an answer of 429 or 503, or a success its caller reads as "wait", after its `Retry-After` — a Source that asks for a wait longer than the 120 seconds a run waits is not asked again before that wait is over, by this request or any other of its limit, and the request fails at once, so the run ends with the snapshot in force — fails a request whose answer does not begin within 90 seconds — the body of a large file then takes as long as it takes — and counts per Source the requests sent, throttled and failed for the ledger. Its waits and its time limits are timers, and so is the deadline of a run: they start only when a Source is asked or a run is started, which only the batch jobs do — `city-from-extract`, `fixed-city` and `places-gather` today, through `CityFromExtract`, `PopularityService` and `PlacesGathering`. The places module builds the client and the runs (`sources.providers.ts`) in every process that imports it, the API's included; building them starts nothing, and no controller reaches them.

| Limit            | Stated by the Source                                               | Kept at                 |
| ---------------- | ------------------------------------------------------------------ | ----------------------- |
| `wikimedia`      | 200 requests a minute to a client that names itself                | 100 a minute, one group |
| `wikidata-query` | about 4 a second and 240 a minute (v2); 60 s of work a minute (v1) | 30 a minute             |
| any other Source | —                                                                  | 60 a minute             |

**The map** (`map/map-connector.ts`). The dated extract the area's file names is fetched once and kept whole, as `city-from-extract` keeps it, and DuckDB reads from it the objects of the area that are of a kind the base keeps: memorial plaques as their own kind, Territories with their boundary and Entrances, the unnamed as unnamed — making a Place of a named record is matching's. An object whose kind is written only under a lifecycle prefix (`disused:`, `closed:`, `was:`, `abandoned:`, `demolished:` and the others of `lifecycle.ts`) is a record of that kind with the prefix as its signal; `opening_hours` of "closed" or "off" is a signal too. Which status a signal proposes is the table of signals (below, "Freshness Checks"). The extract it keeps is the one a city build reads its streets from. `fixtures/sources/fixed-town-extract/variants.json` holds four changes of the S1.1-10 extract of the town — a lifecycle prefix, a "closed" value, a deleted object, a café with other hours — on which the connector's signals are tested; `fixtures/sources/freshness/` holds the same kind of changes of the town the job `fixed-city` gathers, which the map Freshness Check reads.

**Wikidata** (`wikidata/`). Which items have coordinates in an area, and at which revision, is asked of the query service; the items themselves are fetched fifty a request through `wbgetentities`, and only those whose revision differs from the snapshot in force: a record carries its revision, by which it is fetched again as it was (`Special:EntityData/<item>.json?revision=<n>`), so no answer is kept besides the records. A record holds the coordinates, the labels in the configured languages, the classes (`P31`), the heritage identifiers the configuration names (`P1435` and the codes of the country's register, which are data), the articles in the Wikipedias and what says the item is closed (`P576`, `P3999`, `P5817`).

The query is plain SPARQL over the values of the coordinates, without Blazegraph's `wikibase:box`: it runs on the second version of the query service (`query-next.wikidata.org`, QLever), which has no geospatial services and is the one left after June 2027; the first (`query.wikidata.org`) may degrade from February 2027. The endpoint is a setting, `WIKIDATA_QUERY_ENDPOINT`, with that address as its default. The service gives the revision of every item it lists (`schema:version`): `fixtures/sources/wikidata/query-next-answer.json` is its answer to the connector's own query over a tile of a hundredth of a degree, asked once on 13 December 2026 — 240 rows, every one with its revision, in 6.5 s of query time. An item listed without a revision would be fetched again on every run, and the connector says how many in its log. **How an area is cut**: its box is laid on a grid of whole degrees from the meridian and the equator, and every tile that shares ground with the area is one query; a tile that answers more than 20 000 rows is asked again as its four quarters, so no answer is cut short and none nears the deadline of 60 seconds. What lies in a tile and outside the area is left out.

Measured on 13 December 2026, with six requests: the box of the first country holds 108 447 items with coordinates (counted in 2.5 s); the one-degree tile around its capital, the densest, holds 5 348 and answers in 4.7 s of query time and 2.0 MB (the first version with `wikibase:box`: 5 349 in 6.7 s); a tile of a tenth of that over the city alone, 2 519 in 2.5 s. So the country is about fifty tiles — fifty queries, one at a time, two seconds apart at the least. The connector's own query, which also leaves deprecated coordinates out and keeps those on Earth, took 6.5 s for a small tile: the service reads every coordinate whatever the size of the tile, so a run of the country takes five to six minutes of queries. The items of the country with coordinates are about 58 000: a first run fetches them in about 1 160 requests, eleven minutes at 100 a minute; a later run fetches only those whose revision moved.

**Recorded answers** (`source-recordings.ts`) answer an address with a file, or with the MD5 checksum of one; an interface whose addresses carry a query — the query service and the Action API of Wikidata — is answered by an endpoint and the parameters a request must carry, whatever else it asks. Any other address is answered 404.

**Doubles.** `testing/connector-double.ts` stands for any connector — it serves records, fails, times out, answers slowly; `testing/fake-sources.ts` stands for the network of any Source, with the same faults, and `ManualClock` lets a test see every wait. The fixed town's Sources have recorded answers: the extract in `fixtures/sources/fixed-town-extract/fixed-town.osm.pbf`, written from the town's elements and compared with them byte for byte (`UPDATE_FIXED_TOWN_EXTRACT=1 pnpm vitest run fixed-town-extract` writes it again), served at the addresses of the town's city file by `fixtures/sources/recordings.json` (`source-recordings.ts`), which answers any other address 404; Wikidata's in `fixtures/sources/wikidata`; popularity's in `fixtures/popularity/invented-town`.

### Change records, matching and the gathering

The base of Places is gathered from its Sources and matched to Places of our own (S1.3-04; ADR-0030, ADR-0031, points 1–7). Every change to the data of a Place after its first gathering is a **change record** — the one path the gathering, a Curator, a Freshness Check and a Correction take — and every Place is named in each output language.

**Change records** (`internal/changes`; `packages/contracts/src/place-changes.ts`). A record says what changes — an attribute from one value to another, or a Place created, closed, reopened, merged or split, or an attribute confirmed —, where it comes from (the six origins of ADR-0031, point 2: a Source, a Freshness Check, a Correction, a Curator, and two of the base's own — a value derived by a rule, a transliteration or a parent, and a name Preparation proposes), on what evidence (a Source's record and revision or date; a Freshness Check's address, time, hash and fragment, never the page; a Correction's identifier alone, no text and no author; a Curator's note), and its state: `proposed`, `applied` without a person, `accepted`, `rejected` or `superseded`. Records are only ever added; only the state of a proposed one moves on, once (`places.change_record`). The engine (`change-records.ts`) works on a store — the tables of one unit of work (`sql-change-store.ts`), or memory in its property tests — and keeps these rules:

- **Applying** a record writes its value, and the attribute is then set and last confirmed by it (`<attribute>_set_by`, `<attribute>_confirmed_by`). A confirmation renews "last confirmed" only when the confirming origin says what the Place holds.
- **A value offered** by a Source fills an attribute that holds nothing; is proposed to the Curator where a Curator set the attribute (by an edit, or by accepting a proposal); is the Curator's when it changes the kind, status, position or ground of a protected Place or of any Place in an area opened to a Curator; is applied when the Source that supplied the current value changes it; and where another origin set the value — or no record did, as for a Place loaded from a seed — the two disagree, which is the Curator's in an opened area and leaves the value as it is elsewhere (`decideOffer`, the routing table of ADR-0031, point 11, whole since S1.3-07: below, "Freshness Checks").
- **One open Proposed Change per Place, attribute and origin**: a newer one supersedes it. **A rejection is remembered**: what an origin said last of an attribute is not said again until it says something else.
- **Undo** is a new record that restores the value before the one undone, refused when a later record changed the same attribute. A proposal accepted after its attribute changed is accepted as a new record from the current value; so the applied records of a Place in the order they were written always give its state from its first record — the property `change-records.property.test.ts` checks over generated sequences, and `integration/gathering.test.ts` over the tables.

`PlaceChangesApi` (`PLACE_CHANGES_API` of `places/index.ts`) is what the console of S1.3-05 and S1.3-08 calls: the history of a Place, the open Proposed Changes with the current value beside each, a Curator's edit, accept, reject, edit and accept, undo, the names of a Place with their marks, a name Preparation proposes, and what an identifier resolves to — a Place merged into another keeps its row with a marker (`merged_into_place_id`), so its identifier resolves to the other.

**Names per language** (`internal/names`; `I18N-2`; ADR-0030, point 19). In each output language of the country, the name of the first Source of its rank that has one; where none has, a transliteration of the local name, marked so. The schemes are data of the country, in `apps/api/data/transliteration/` — the official romanisation of Belarusian geographical names of 2007, the one on the street signs and in the metro of the first city (`be-national-2007.json`), and the same conventions applied to Russian letters (`ru-by-national-conventions.json`), both the owner's choice of 13 December 2026; a language no scheme reaches gets the local name as it is written, marked the same way. A Curator's name is never replaced; a Source's name replaces a transliteration and a name Preparation generated; a generated name replaces a transliteration and nothing else. The version of a city carries each name with its mark.

**Matching** (`internal/matching`; ADR-0030, point 7). A pure function of the records, the Places, the links kept between runs (`places.source_link`) and the settings: the same input in any order gives the same plan.

1. **The map.** A record linked before keeps its Place, however it is renamed or moved: identifiers stay put. A record that repeats another of its kind (`repeats.ts`) goes where that one goes. A record linked to nothing is matched by position and name to a Place no record of the map holds — one of a seed, or one whose record was deleted and drawn again. A record matched to nothing makes a new Place only if it is of a kind the base keeps and is named in a Source — its own names, or those of the Wikidata item it links to.
2. **Explicit links** of the map to Wikidata, accepted when a class of the item fits the kind of the Place (the classes are data of the country, `matching.classKinds` of its gathering file), or when none of its classes is known and it stands near; an item of a class that is no Place — a street, a stop — is never matched.
3. **Position and name** for every other item against every Place. A score is per mille: the likeness of the names (the same name, every word of a name of two words or more, or the share of letter pairs in common), times what the distance leaves of it — all within 50 m, down to a half at 250 m —, halved when the item's classes are known and none fits, lowered a little for a record of the map of another kind. At **850** a pair is matched; from **550** it is doubtful — queued for a Curator in an area opened to one (`places.doubtful_match`, read and decided through `PlacesGatheringApi`, shown in the Sources tab of S1.3-08), left unmatched elsewhere, and no Place is made of it; below, it is no pair. A pair a Curator rejected is never matched or queued again.

The thresholds are set on **the labelled set of match decisions**, `apps/api/fixtures/matching/labelled-pairs.json`: the pairs of the fixed town, and the real pairs of research report 07, §3.4 whose map object is a Place of a kept kind; `labelled-set.test.ts` checks that matching agrees with every one. The owner reads and labels the doubtful pairs on the sheet written from it, `apps/api/fixtures/matching/labelled-pairs.md` (`UPDATE_LABELLED_SHEET=1 pnpm vitest run labelled-set` writes it again); the owner's answers go into `owner` of the set.

**The gathering** (`internal/gathering`; ADR-0030, point 8) of a country, which `job places-gather` and `job fixed-city` start:

1. The map and Wikidata are read over the country, each through the connector framework. A Source that fails leaves its last snapshot in force, and the gathering then applies nothing: it changes nothing in the base (`NFR-11`), and the next run catches up.
2. The records are matched to Places.
3. In one unit of work: a Place for each record that makes one, with **one creation record** that holds its first state and refers to the snapshot of the run it came from; the **adoption** of each Place loaded from a seed that a record of the map matched — its identifier stays, its first record holds what it held, and only the attributes its Source agrees with count as set by that Source; the links; the doubtful pairs; and for every Place linked before, what its Sources now say, through change records. A run whose Sources say what they said changes nothing.
4. Every Place is put in the city it lies in — a city loaded after its Places takes them in; which city a Place belongs to follows from the boundaries of the cities, so it is written with no change record —, the tree of every city of the country is recomputed — each change of parent a change record derived by the rule of the tree (`TerritoriesApi.assignParents`) —, the ledger's lines get their matched and unmatched records, and the extract is recorded as the streets input of the cities the gathering file names.

A job never merges, splits or removes a Place. A Place is **protected** (ADR-0030, point 2) when a Curator decided something of it, or a saved Route version, a copy or a Route Page refers to it — the planning module answers that (`ROUTE_PLACE_REFERENCES`, `PlaceReferrers`), and the job hands its answer over; a Visit (S1.6-03) and a Dossier (S1.4-03) join it when they exist. The Routes only offered, kept with their request, protect nothing.

**The gathering file** of a country (`gathering-file.ts`) is data, as a city's file is: the country's regions, the ground its Sources are read over, its output languages and currency, its dated extract and its Wikidata, the rank of its Sources and its transliteration schemes, which classes of Wikidata fit which kinds, and the cities whose streets its extract gives. The fixed town's invented country has one beside its doubles; the first country's comes with its gathering (S1.3-12).

```bash
docker compose run --rm job places-gather                        # the fixed town, from its doubles
docker compose run --rm job places-gather <gathering file>      # a country, from its Sources
```

### Freshness Checks

The base is re-read by Freshness Checks (S1.3-07; ADR-0031, points 7, 8, 10, 11, 15, 16; ADR-0011, point 6; `PLC-7`; `internal/freshness`). They are rows of `places.freshness_check` — what, every how many days, on or off, last launched and run, its outcome, next run — seeded with the map and Wikidata weekly and the Sources of popularity monthly; the state heritage bank's row comes with its connector (S1.4-02), the website's with its check ([below](#the-website-freshness-check-and-the-places-to-check-in-person)). The hourly tick launches every row that is on and due as `job freshness-check <check>` and moves its next run one interval on, so a check runs once in each; one that failed is due again a day later. A Curator starts one by hand through `FreshnessChecksApi.startByHand` of `places/index.ts`, which the console's switch calls in S1.3-08; two starts within a minute launch one job.

- **The map** re-reads the extract of each country the configuration names — the fixed town's invented country (`FIXED_CITY_GATHERING`, `FIXED_CITY_SOURCES`) — through the gathering, with the snapshot of Wikidata in force: records compared with the snapshot in force by what they say, not by version, so a missed run loses nothing.
- **Wikidata** re-reads the items over the country, those whose revision moved, and what says an item is closed, with the map's snapshot in force.
- **The Sources of popularity** are composed again for every published city; the city whose Sources are recorded beside its seed — the fixed town — is replayed from them, reaching no network. Its Key Places are seeded again after.

What a check finds goes through change records, as every writer of a Place does. A Place found unchanged writes nothing; the line of the ledger says what was read. Confirmations are written where evidence was read: a new `check_date` on the map confirms the status and hours it says, `check_date:opening_hours` the hours, each only where that is what the Place holds. A Source that does not answer changes nothing and leaves its last snapshot in force (`NFR-11`): the job fails, its launch says so, and the row of the check says why.

**The table of signals** is data, `apps/api/data/status-signals.json` (`status/status-signals.ts`), with the starting values of ADR-0031, point 8: a kind under `disused:`, `closed:` or `construction:`, and hours that say "closed" or "off", propose a Place closed for a time; under `was:`, `abandoned:`, `demolished:`, `destroyed:`, `razed:` or `removed:` one closed for good; `planned:` and `proposed:` are no Place yet; a record of the map gone from the extract, while no object of the same run matches its Place, proposes it closed for a time and, once it has been gone 30 days, for good — counted from `gone_since` of its link, by the clock of the run; a day Wikidata says an item was dissolved (`P576`) or officially closed (`P3999`), once it is past, and the state of use "permanently closed" (`P5817`, `Q104664889`) propose it closed for good.

**The routing table** of ADR-0031, point 11 is `decideOffer` of `changes/change-records.ts`, row by row in `routing-table.test.ts`: a Correction is the Curator's everywhere; any change to an attribute a Curator set is the Curator's; what a Freshness Check read from a page is the Curator's in an area opened to a Curator, and kept elsewhere; a closure, a reopening, a change of kind or a move of a protected Place is the Curator's everywhere — so a protected Place is never closed without a Curator —, and of any other Place the Curator's in an opened area; filling an empty attribute, a value the base derives, a name Preparation proposes, and what the Source that supplied a value says of it, are applied, marked as not reviewed; two origins that disagree are the Curator's in an opened area, and elsewhere the value stays and the disagreement is counted in `places.disagreement`, one row per Place, attribute and origin while it lasts, for the freshness of the area that S1.4-09 shows. The distances in the rules are settings (`gathering/routing-settings.ts`): a record of the map whose point moved more than **250 m** from its Place — a Place drawn as a point; a Territory is redrawn, not moved — leaves it: a new Place is made of the record, and the old one is offered closed for good by the same table; re-linking its Dossier is the Curator's (`CuratorApi.move`). Nearer, the Place keeps its identifier and its point moves with the record.

`integration/freshness-checks.test.ts` fires the tick by hand over HTTP against the town gathered with its Curator's decisions, its map Source serving `fixtures/sources/freshness/town-changes.json` — one café's other hours, one deletion, one lifecycle prefix — and expects exactly the records of `expected-records.json`.

### Photographs of Places

A Place shows the photograph its Wikidata item names as its image (`P18`), read from Wikimedia Commons (S1.11-01, brought forward from S1.4-01; `KNW-17`, `NFR-19`; ADR-0011, point 4; `internal/photos`). The reader (`photo-reader.ts`), for each Place of a city that has a Wikidata item — the one the gathering linked to it, else the one its map record names (its `wikidata` tag, as a city made from its extract keeps it) — and no reading yet:

1. reads the items' images from Wikidata, fifty a request (`wbgetentities`);
2. reads each file from the Action API of Commons (`prop=imageinfo` with `extmetadata`), fifty a request, at the two widths a photograph is kept at — 330 pixels for the square of a stop, 1 280 for the head of a page, both widths Wikimedia serves without making them for the asking (`PHOTO_WIDTHS`);
3. keeps a file only under a licence that allows reuse — public domain, CC0, CC BY, CC BY-SA, any version (`reusableLicence` of `commons.ts`) — and with its author stated; any other licence is counted by its name and the file is not fetched;
4. fetches both thumbnails and puts them in the public bucket under the hash of their content (`photos/places/<SHA-256>.jpg`), and keeps in `places.place_photo` the file, both keys, the author as plain text (the `Artist` of the description page with its markup taken out, else its `Credit`), the licence's short name and address, the file page and the day it was read.

Every request goes through the client of every Source, as the Source `wikimedia-commons` in the group of Wikimedia (`STATED_SOURCE_LIMITS`). `places.place_photo_reading` keeps what the last reading of each Place found — kept, no image, a licence refused, no author — so a run repeated asks nothing and changes nothing; a Place gets its reading only once all of it is kept, so a run that stops leaves the rest to the next. `PlacePhotosApi.photosOf` gives a Place's photograph with the addresses of the public bucket, and planning names it on every Place it answers with (`routePlaceSchema.photo`): the Places and the spare Places of the Routes offered, those of an edit, of a saved version, and those of a Route Page read now (`photographed.ts`).

The fixed town's town hall, history museum and old bridge name files of Commons under CC0, recorded with their thumbnails in `fixtures/small-fixed-city/sources/commons/` on 14 December 2026; its planetarium names a file written by hand under the GFDL alone, which is refused. `job fixed-city` reads them last, from those answers.

### Dossiers and Stories of Places

What the guide knows of a Place (S1.11-01, brought forward from S1.4-01, S1.4-03 and S1.4-09; `KNW-4…8`, `KNW-15…17`, `KNW-20`; the `knowledge` module) is prepared once per Place by `KnowledgePreparation` (`internal/preparation.ts`), the stage `knowledge` of `job demo-area`, and kept in the schema `knowledge`:

1. **The sources.** For each Place with a Wikidata item, the item is read with its labels, its sitelinks and its last revision (`wbgetentities`, fifty a request), then the items its claims name, for their labels; then the lead of its articles of Wikipedia in Russian and English, as plain text at their latest revision (`prop=extracts|revisions`, twenty a request), cut at the end of a sentence within 2 200 characters (`internal/sources/encyclopedia.ts`). Every request goes through the client of every Source of the places module (`PlaceCardsApi.wikimedia`), the Sources `wikidata` and `wikipedia` in the group of Wikimedia.
2. **The Dossier** (`knowledge.source`, `knowledge.fact`, `knowledge.dossier`). The claims of the item make facts with no model, stated in both languages from the labels they name (`CLAIM_PHRASES` of `dossier/claim-facts.ts`: what it is, when it was built or opened, its architect, author, style, namesake, heritage status…), with the item as their source (CC0 1.0). A model splits each lead into atomic facts, each with the sentence it was taken from (the task `fact-extraction`, `dossier/extraction.ts`); a fact is admitted only when that sentence is in the article as it was read — stress marks, spaces, the kinds of quotes and dashes set aside — and keeps the model and its version; the article is its source, at its revision, under CC BY-SA 4.0 (`KNW-4`, `KNW-5`). A source keeps the day it was read and the hash of what was read.
3. **The Story** (`knowledge.story`). From a Dossier whose articles are read, a model writes the Place Story in each language (the task `story-writing`, `stories/story-writing.ts`), given the Place's name and its facts alone, each under a label `F1`, `F2`…; it answers sentences, each factual or not, a factual one with the labels it rests on. A factual sentence that cites none, or a label the Dossier does not have, is removed; with fewer than three factual sentences left the Story is withheld and why is kept (`KNW-8`; the entailment check of ADR-0013 stays in S1.4-03). A Place with no fact gets no Story and no model is asked (`KNW-6`). A Story keeps the model and its version (ADR-0004, point 9) and is "not verified" until a Curator verifies it.

A Place with a complete Dossier asks its Sources nothing, and a Story kept — written or withheld — is not written again, so a second run changes nothing and calls no model. With no model — none configured, no key, the replay adapter with no recording, a limit of a free tier spent — the Dossier keeps the facts of the claims and waits (`extraction = 'waiting-for-model'`), no Story is written, and the run says so; the next run reads the articles of the waiting Dossiers only. A Source that does not answer stops the run, which keeps what it did.

`GET /api/places/:placeId/knowledge` (`placeKnowledgeEndpoint`) gives anyone, without a token, a Place's name, kind and photograph with their credit, its facts each with its source, and its Stories; a sentence whose fact is gone is given as not factual (`read-side/place-knowledge.ts`). The screen of a Place (`apps/mobile/src/place/PlaceScreen.tsx`, `/place/<placeId>`) shows it in the app and on the public web; the name of each stop of an offered Route, of a saved one and of a Route Page leads there.

`preparation.test.ts` runs the stage over an invented town with a scripted model; `integration/place-knowledge.test.ts` runs it over the fixed town gathered from its Source doubles — the leads of its town hall and history museum are recorded in `fixtures/small-fixed-city/sources/wikipedia/` — against Postgres, and reads a Place over HTTP.

### The website Freshness Check and the Places to check in person

**The website Freshness Check** (S1.3-08; ADR-0031, points 3, 17, 18; `internal/websites`) is the fifth row of the table: every 91 days, off until a Curator switches it on, and only over the areas opened to a Curator. It runs as one durable workflow per run (`places.website-check`, [below](#durable-workflows-and-the-worker)): the API's start by hand enqueues it and launches the worker itself (`startByHand('website')`, ADR-0012, point 3), and the tick's job `freshness-check website` does the same once an hour at most. Its first step chooses the Places: of the opened areas, not closed for good, whose website address — the tag `website`, else `contact:website`, else `url`, a bare host read as `https://` — is no social network, map, listing or booking service (`apps/api/data/website-hosts.json`, a host or under one) and is written by no other Place of the base (a chain, a directory), and that were not read this quarter; a failed reading only is tried again. Then each Place goes through the same fixed steps, whose results the library keeps: **fetch** — the `WebPages` port reads the robots file of the host, then the page once, following at most two redirects within its own host, under the client's name `SOURCES_USER_AGENT`, in at most 20 seconds a request and 2 MB a page; the page is read in memory, and the step keeps its SHA-256, the hours its schema.org markup gives (JSON-LD `openingHours` and `openingHoursSpecification`, microdata `itemprop="openingHours"`), the one fragment of at most 300 characters from a word about working time — in Russian, `be` and English — to a time range beside it, digits that look like a telephone number left out, and whether the page names the Place (its name, or what its name quotes) or its street; never the page — **read markup** (into the syntax of the map, days grouped by their times, as the standard parser writes it back), **find the fragment**, **the place of a later model step** (it calls nothing, ADR-0031, point 18), **compare** with the hours of the base, and **propose**, which writes, in one unit of work, the reading (`places.website_reading`: address, time, hash, outcome, the markup's hours, the fragment) and what it found through change records of origin `freshness-check:website` with that evidence: markup equal to the base is a confirmation; other hours from markup a Proposed Change; a fragment without markup waits for the Curator, who **enters the hours** it shows — an accepted change with the fragment as its evidence, refused while the planner's parser cannot read them — or **dismisses** it; a page that names neither the Place nor its street is no evidence, keeps no fragment, and proposes the address removed from its tags. A robots file that refuses, or 401, 403, 429, 451, is accepted — the reading alone, and no new one before the next quarter; a name that does not resolve, or 404, 410, means the website is gone: the reading alone, the status of the Place unchanged, and the Place on the list below; a timeout, a server error or a broken connection is a failed reading that changes nothing. A last step marks the run on the row of the check. In tests, and in an environment that sets `WEBSITE_RECORDINGS`, the port replays the pages recorded in `fixtures/websites/recordings.json`; every one of them carries a private sentinel in its footer, which `integration/website-check.test.ts` looks for in every table — the library's own `workflows` included — and finds in none.

**The Places to check in person** (ADR-0031, points 8 and 19) are those of a city's areas opened to a Curator — not closed for good, merged, removed or hidden — that have no website of their own, or whose website was gone at its last reading. **Their order** (`in-person.ts`), so that a test computes it by hand: a Place never confirmed — its status last confirmed by no confirmation record since it was gathered — first; then by the day, in UTC, its status was last confirmed, the oldest first; on one day, and among the never confirmed, a Key Place before any other, then more page views first (none last), then the identifier as a number. A Curator **confirms** a Place from the list — a confirmation of its status, and of its hours when it states them, the Curator's, with one entry of the audit log — which takes it to the end; a correction is an edit on the Place's own page. `WebsitesApi` (`WEBSITES_API` of `places/index.ts`) gives the console the fragments beside the current hours with the record that set them, the shares of the last readings, and the list; `integration/website-check.test.ts` starts the check by hand through the console's API over the town gathered from an extract that writes a website on nine Places of its old town, drains the worker in the test's process on its own code, finds each outcome, enters hours, dismisses a fragment and confirms two Places from the list, each with its entry of the audit log.

### Held runs and the queue of Proposed Changes

**A run that would change too much applies nothing** (S1.3-08; ADR-0031, point 12). The gathering tallies, in its unit of work, what the run writes as a change — applied or proposed to a Curator, not a confirmation, not a value said before or kept — of the Places that had a record before it (`gathering/run-tally.ts`): the Places it closes (a Place closed already is not closed again), the Places it moves away from, and the Places it changes per area, over the Places the area held. Over a limit, the unit of work is rolled back, and a new one writes the row of the held run (`places.held_run`) and the alert's intent to the notification outbox together (`NOTIFICATIONS_API`), which delivers it after that commit — to `PROMENADE_ALERT_EMAIL`, the mail catcher's in the local environment. The limits are data, `apps/api/data/run-limits.json`: more than **20** closures, or more than **50 per mille** of the Places of an area where the run changes at least **10** of them — the share of a small area is noise, and the mass edit the limit is for changes hundreds at once. The first gathering of a country, and the adoption of Places loaded from a seed, change nothing that was there and are never held. A held run's lines of the ledger stand, and its snapshots are in force: a later run judges the base against them again, and is held as long as its Sources say what they said. A later run of the country that passes or is held supersedes the runs held before it. A Curator **releases** the last held run of its country — it stands `releasing`, with its entry of the audit log, and the console then launches `job held-run-release <held run>`, which gathers the country again on the snapshots in force (`read: 'none'`), the limits lifted for that run, and marks it `released` in the same unit of work as what it applies — or **discards** it, and nothing of it is applied.

**The queue** (`queue/`; `ChangeQueueApi`, `CHANGE_QUEUE_API` of `places/index.ts`; ADR-0031, point 13) groups the open Proposed Changes of a city by run and by sort — a closure, a reopening, a change of kind, of where the Place stands, another attribute, a name, contacts (a change of the tags where only a website, a telephone or an address differ), hours —, the groups in that order and a Place's changes together; the changes no run wrote — a Freshness Check of a page, a Correction, a rule — are grouped by their origin. Within a group a Key Place comes first, then the more popular by page views (none last), then the Place whose oldest change is older; or the oldest first, as the Curator chooses. Each change carries the value the Place holds now and why it waits — the row of the routing table that proposed it, read as the Place stands now (`change-sorts.ts`). **Low risk** is data, `apps/api/data/low-risk-changes.json`: hours from a Source or a website's markup, contacts, a name in another language than the local one from a Source; never a closure, a reopening, a change of kind or a move, never hours that say "closed" or "off" — what the table of signals reads as closed —, never a Correction; a file that lists one of those as of low risk is refused when it is read. A group all of whose changes are of low risk can be accepted at once: the console names the records it showed, each must be an open change of that group and of low risk, or nothing is accepted. Accept, reject, edit and accept — the hours, a name, the status, the kind, checked as an edit of the Place editor is —, accept a group, release and discard each take the caller's unit of work, in which the console writes one entry of the audit log (`console/internal/proposed-changes`). The page also counts the changes applied without a person in the last thirty days, marked as not reviewed, the significant changes of the base in thirty days, and the changes of a usual week — the median of the last twelve — and of the busiest.

`integration/held-runs.test.ts` fires the tick by hand over HTTP against the fixed town gathered with its Curator's decisions, its map Source serving an extract in which every Place says its hours are "off": the run is held, writes no record and changes no Place, its one alert reaches the mail catcher through the outbox, a Curator releases it through the console's API and its job applies exactly the records of `fixtures/sources/freshness/held-run-expected.json` (`UPDATE_HELD_RUN_EXPECTED=1` writes them again, to be read before they are committed), and a second held run is discarded and applies nothing. `integration/proposed-changes.test.ts` makes a group of closures and a group of hours of low risk with a map Freshness Check over the old town, and accepts, rejects, edits and accepts, and accepts a group through the console's API, each with its records and one entry of the audit log, the refusals with none.

### The Sources tab

What the Sources tab of the console reads (S1.3-08; ADR-0030, points 7, 10, 11; ADR-0031, points 15, 21) is `SourcesApi` (`SOURCES_API` of `places/index.ts`; `internal/sources-tab`), every figure read from the tables, none kept beside them:

- **The Sources of a city** — the map and Wikidata, as the gathering file of its country names them (the files the configuration names: the fixed town's today, a real country's with S1.3-12), each from the last line of the ledger over its country, its regions or itself: licence, when, records read, requests that failed or were throttled, and over what it was read; the map is the base itself, and Wikidata's share matched is that of its last run that succeeded, per mille, rounded down. The Sources of popularity come from the city's last composition (`places.popularity_run`): one that failed and was kept says so, one switched off is left out, and each is linked to the Places by the identifiers of the map and Wikidata. The Places' own websites are a Source of their own, read at the Place's address, from the last reading of the website check (`places.website_reading`). Each names the Freshness Check that reads it again, which the tab's "start" launches.
- **Coverage** — the Places, not merged into another, of the country (its regions below it included), of the city's region when it is not the country, and of the city, each with how many no Curator decided anything of — no record of a Curator's, none a Curator decided —, under the names of the region or the city in every language.
- **Doubtful pairs** — the open ones of the city's areas (`places.doubtful_match`), with where the record stands: a pair keeps it in its evidence since S1.3-08, so that the two are drawn on the map; one queued before has none. A Curator's answer is written in the console's unit of work with its entry of the audit log: one Place links the record to it, two different ones is remembered and never queued or matched again. A pair answered already answers `decided: false` and writes nothing.
- **Freshness Checks** — the table with what each found: off while it is switched off, not run before its first run; then for the map and Wikidata the changes — of an attribute, a closure, a reopening — their Sources' runs wrote in the last thirty days, for popularity the changes the rule of Key Places wrote, for the websites the share of those read that answered at their last reading; else nothing new. The runs of a check are its Sources' lines of the ledger, newest first, with the records each read, the change records it applied without a person and those it proposed to a Curator — a proposal a Curator accepted as a new record counted once —, and `held` where a held run names the line and was not released (ADR-0031, point 12); popularity's are its compositions, the websites' its readings by run. A Curator switches a check on or off and changes its interval in the unit of work of the audit entry (`FreshnessCheckStore.change`): a check switched off keeps its next run, and runs at the first tick after it is switched on again if that is past; a new interval moves the next run to one interval after the last launch, and a check never launched keeps its next run, brought forward to one interval from now if that is sooner. A start by hand launches first and writes its entry after, so a launch that fails writes none.

`integration/sources-tab.test.ts` reads the tab over the fixed town through the console's API — its Sources, the names of its regions in both languages, its doubtful pair — and decides the pair, switches a check off and on, changes two intervals and starts a check by hand, each with exactly one entry of the audit log, and refusals with none.

### The pedestrian graph (`PGR`, version 1)

| Section    | Type                    | Holds                                                                                                                          |
| ---------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| header     | `uint32[8]`             | `0x31524750` ("PGR1"); format version `1`; Travel Mode (`0` foot, `1` bicycle, `2` car); node count; edge count; three zeros   |
| `firstOut` | `uint32[nodeCount + 1]` | index of the first outgoing edge of each node; the edges of node `n` are `firstOut[n]` up to, not including, `firstOut[n + 1]` |
| `head`     | `uint32[edgeCount]`     | the node an edge leads to                                                                                                      |
| `cost`     | `uint16[edgeCount]`     | deciseconds at normal pace, `0…65535`                                                                                          |
| `flags`    | `uint8[edgeCount]`      | bit 0: stairs. The other bits are zero today, and a reader ignores a bit it does not know                                      |

Edges are directed: a street walked both ways is two edges. The edges of a node are in ascending order of `head`, then of `cost`, so that two builds of the same streets give the same bytes. A reader refuses a file whose magic, version or lengths do not fit, and a Travel Mode other than the one it was asked for.

### Where the nodes are (`PGN`, version 1)

The one file of a network that holds coordinates, and the reason no other does. It lies beside the graph in a city version, and `routing` never reads it: the code that snaps a point to a node and that turns the nodes of a path into the walking line of a leg (`RTE-19`) does, outside `routing`.

| Section     | Type               | Holds                                                             |
| ----------- | ------------------ | ----------------------------------------------------------------- |
| header      | `uint32[8]`        | `0x314e4750` ("PGN1"); format version `1`; node count; five zeros |
| `latitude`  | `int32[nodeCount]` | degrees times 10 000 000, rounded to the nearest whole number     |
| `longitude` | `int32[nodeCount]` | the same                                                          |

Node `n` here is node `n` of the `PGR` file built with it; a reader refuses a file whose node count differs from the graph's. Seven decimal places of a degree are about a centimetre.

### The sparse matrix between Places (`PMX`, version 1)

| Section           | Type                     | Holds                                                                                                                      |
| ----------------- | ------------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| header            | `uint32[8]`              | `0x31584d50` ("PMX1"); format version `1`; Travel Mode; Place count; pair count; the walking cut-off in seconds; two zeros |
| `placeNode`       | `uint32[placeCount]`     | the node of the graph each Place stands at                                                                                 |
| `firstPair`       | `uint32[placeCount + 1]` | index of the first pair of each Place, as `firstOut` above                                                                 |
| `to`              | `uint32[pairCount]`      | the Place a pair leads to, in ascending order within a row                                                                 |
| `seconds`         | `uint16[pairCount]`      | whole seconds at normal pace on the shortest path                                                                          |
| `secondsNoStairs` | `uint16[pairCount]`      | the same on the shortest path without a stairs edge; `0xFFFF` when there is none within the cut-off                        |

A Place is known here by its index: the order of the Places in the city version, which carries their identifiers. Pairs are directed, and each direction stands on its own: the pair from one Place to another is stored when the shortest walk that way takes no longer than the cut-off, whatever the walk back takes, so a pair of Places answers the same as a search between their nodes. A Place is never paired with itself. A pair that is not stored is "no path": never guessed and never free (ADR-0009, point 4). The cut-off is at most 65 534 seconds.

## The trigger rules

`packages/triggers` decides what happens on an Outing from the stream of position fixes and from what the player reports, as pure functions over plain data:

```ts
let state = startOuting({ travelMode, config: defaultTriggerConfig, places });
const step = advance(state, fix); // → { state, events }
```

- The numbers — radius bounds, confirmation, the uncertainty limit, the leave factor, the passing factor, and those of the Visit rule — are data, keyed by Travel Mode (`src/config.ts`); a Place may carry a radius of its own and carries the visit the Route plans at it.
- **Arrival** (T1–T4, T7, T10; `advance.ts`, `scenes.ts`). Places closer than two radii are grouped into scenes when the Outing starts. An `arrived` event names the scene, the Places whose automatic start falls now (each at most once per Outing) and the manual Places to prompt for. With accuracy worse than the limit the event is `ask`, and `confirmArrival` takes the person's "yes".
- **Stories** (T6, `OUT-5`; `stories.ts`). The first Story whose automatic start falls plays (`story-start`); one that fires while another plays waits (`story-queued`) and is never dropped; when the Party leaves its scene before it played, it is offered as "tell me on the way" (`tell-me-on-the-way`). `storyEnded` starts the next that waits, `storyStartedByHand` plays one by hand and spends its automatic start, `setAutoPlay` switches automatic start off and on.
- **The Route** (T8, T9; `route-order.ts`). The scene the Party heads for — the first after the furthest reached that it has neither reached nor passed — is `passed` when the Party came within its radius times the passing factor without arriving and then went beyond that distance times the leave factor; nothing that plays stops. An arrival beyond that scene is accepted, and `replanning-offered` names the Places left behind.
- **The Visit rule** (`OUT-8`; `visits.ts`): a stay after the arrival of the smaller of a minute and 30 % of the planned visit, half the Story heard within two radii (`storyHeard`), or a mark by hand (`markVisited`). A `visit` event carries the Place, the time rounded to five minutes, the method and the share heard — never a position, which a property test holds to.
- **Straying** (`OUT-12`, the half of S1): no input ever takes away a Visit, an automatic start, what was heard or where the Party stands on the Route, however far it strays; a property test inserts excursions of any length.
- The state is plain data, so the app can store it and resume an Outing after a restart. It holds positions — the Places and the last fix — and stays on the device.

A recorded track (`src/track.ts`) is a JSON object with a header — format, version, `origin`, a description, the Travel Mode — and the fixes. `origin` is `synthetic` or `test-walk`; there is no value for a person using the product, and `parseRecordedTrack` refuses a track without a known origin. `syntheticTrack` draws a track on a flat plan in metres from walks, stops, jumps, gaps and changes of accuracy, the same for the same seed. The plan lies at a point of open sea: tracks and fixtures belong to no city.

The named fixtures are in `src/testing/fixtures.ts`, one or more per rule, each firing and not firing; `src/testing/script.ts` walks a fixture with the player's reports in between; the generator of whole Outings for the property tests is in `src/testing/track-arbitraries.ts`.

`src/test-loop.ts` is the test area of the device check: Places evenly round a circle on a flat plan, laid round any point, and the walk round it as track segments — the same plan in the application and in the script that feeds an emulator.

## The planner

`packages/planner` answers a planning problem, which asks for one option of a request by its number (ADR-0006), in integers, in one thread, with no clock. The answer is a Route; or `infeasible`, with a reason by a stable code and the ways out; or `no-further-option`, when no Route differs enough from the options with lower numbers. `planFirstOptions` gives what a request is first answered with — the options 0 to 2 that exist — planning each once.

1. **Configuration.** The numbers that are not in a request — the limit and the ceiling of the preselection, the weight of popularity and how it ranks, the worth of a Place by itself, of a visit and of a visit inside, the share of the budget kept as the buffer, the length of an Outing that gets a Break, the longest run of one category and the price of a Place beyond it, the walk before a first stop, the share of the Places the first option may take and the least an option keeps of the first, the budget of the search in iterations — are a versioned configuration (`src/config.ts`). `planner-1` is the configuration of S1.1-05 to S1.1-10; `planner-2`, current from S1.1-11, plans the outing a local would walk. A problem names the one it is planned with in `versions.plannerConfigId`, and an identifier that names none is refused: a Route is a function of the request, the city data, the scores and these numbers (`NFR-2`). A configuration that has planned a Route is never edited; a change is a new entry. Any code may read the configuration through `@promenade/planner/config`.
2. **Preselection** (`src/preselect.ts`) leaves out what the request forbids, keeps the pinned Places, and reduces the rest to the limit by worth, then score, popularity and identifier, under a ceiling per kind.
3. **The search** (`src/search.ts`) seats the pinned Places, inserts the cheapest feasible stop, and improves by insert, remove, swap and two-opt moves with a shake between rounds. Its generator is seeded from a hash of the request and the option number; ties are broken by Place identifier; it stops on a count of iterations. A Place's worth is what the Party's themes and popularity give it, plus one per member, grown with the square root of its visit against ten minutes and, for a visit inside the request allows, by the configured bonus. Under `planner-2` a Route compares by a Place over none, then its worth less a price, for each member of the Party, for each Place beyond the longest run of one category (the kind where a Place has none), then less monotony, more Places and an earlier finish; under `planner-1` monotony came first. A Place within a minute's walk of the start is not the first stop unless it is pinned or nothing else can start the Route.
4. **A Break** is added to an Outing longer than the configuration says, or when the request asks, and placed near the middle. A Break the Party wants without asking — someone likes food on an Outing of ninety minutes or more — is tried as a long Outing's is, and kept where the Route still holds a Place.
5. **Options** come from the weight profiles of the configuration — under `planner-2` the classic profile keeps the request's lean and the unusual one leans further from the familiar, so that each setting of "Which places" plans a first option of its own (under `planner-1` classic leaned to the familiar); relaxed uses three quarters of the time — and each must differ from the options before it by the share of stops the configuration states; otherwise there are fewer options, never the same Route twice. The first option takes at most the configured share of the Places the search works on, and an option that takes less than the configured share of the first's time is a stub of it and is not offered, however many Places it holds. A request that leans to the unusual gets its unusual option first. The same number always gives the same Route.
6. **"Why it is here"** is a list of features from the planner's own numbers — a theme with what it added to the score, `popular`, `off-the-beaten-path`, `on-the-way` for a Place nothing speaks for, `pinned` — and never a text; a Place no Source of popularity knows is never called popular or off the beaten path: the client chooses the words by feature and language.
7. **When nothing fits**, the reason is one of five codes (`no-path`, `budget-below-travel`, `all-closed`, `pinned-do-not-fit`, `nothing-fits`), and every relaxation listed has been tried: applied alone, it gives a Route. A walk from the start to the finish with no Place on it is not a Route; such a request is infeasible.

The texts of the characters, the features, the reasons and the relaxations are keys of `packages/i18n` under `planning.`, and a test of the planner holds every code to the catalogue in both languages.

On the server the planner never runs in the request's thread. `PlannerPool` (`apps/api/src/platform/planner-pool`, with a README of its own) runs each plan and the verification after it in a worker thread, one request per thread; `PLANNER_POOL_SIZE` and `PLANNER_POOL_QUEUE_LENGTH` set how many run and how many wait, and a request beyond that is answered at once with `server.busy`. The first options of a request are planned in one run of a thread, one after another, and the matrix of the problem is handed to the thread as one block rather than copied. A run that takes longer than `PLANNER_TIMEOUT_SECONDS` (10) has its thread stopped and replaced, and the request is answered with `planning.timed-out` — never with what the search had found by then. A thread is started when it is first needed; the only timer is the limit of a run in progress. Only the pool's thread imports the planner — an import rule keeps it out of the rest of the API.

### The planning endpoint

`POST /api/routes/requests` ([`apps/api/src/modules/planning`](../apps/api/src/modules/planning)) turns a Route request into verified Route options. It needs no token. In order: a caller at the limit of Route requests is refused (`CostlyRequests.check`); the request is planned outside any transaction; one short unit of work counts it and stores it with the Routes offered — so a request that is refused, fails or is rolled back stores and counts nothing. The limit therefore bounds what is answered and stored, not the planning itself: requests of one caller that arrive together under the limit are all planned, and those beyond it are refused when they come to be counted. What bounds the planning is the pool, with `server.busy`. Option number 0 asks for the first options, two or three of distinct character; any other number asks for that one option.

**From a request to a problem** (`internal/prepare-request.ts`). The published version of the city is read through `PlacesApi.publishedCity` and kept in memory per city, one version at a time (`LoadedCities`). The start and the finish — a picked point, or the centre of the cell a position was coarsened to — are snapped to the nearest node with an edge (`snapToNode` of `packages/geo`); beyond `snapLimitMeters` the answer is `planning.outside-any-city`. Candidates are the Places of role `stop` that the time budget reaches through any chain of Places (`PlaceReach`), plus the pinned ones. Every time is searched for within the walking cut-off, except the walk between the start and the finish, which goes as far as a walk of the whole budget. Where the cut-off does not join the start and the finish, and the plan has no Route for a reason other than that walk, the request is planned once more with the walks from the start and to the finish as far as the budget too, and that plan's Routes are the answer; a Route found within the cut-off is never planned that way, and the rebuild of an option decides the same. A request still with no Route is planned once more over every Place within the walking cut-off, where that adds Places, so that "add N minutes" is found. A Break option is every Place of kind `venue` in the version; the answer says in `breaks` which Place each Break of its Routes is taken at, and lists that Place among `places` with those of the stops. Opening intervals are those of the version, moved by whole weeks for a date outside its horizon (ADR-0029, point 6). The numbers of the conversion — the snap limit, the weight of a liked and of a disliked theme, the paces — are `PlanningSettings`, starting values.

**From a plan to an answer** (`internal/offer-routes.ts`). The first options of a request are one `PlannerPool.planFirstOptions` call, and a further option is one `PlannerPool.plan` call; a plan past the limit of the pool is answered `planning.timed-out` (503), which the app explains with "try again". A Route with violations, without a walking line for every leg, or with a Place closed at the re-check is never answered (`RTE-6`): it is logged as the incident `planned-route-not-offered` with the request identifier, the option number and the codes, and no coordinate. The answer lists the first unbroken run of accepted options. The walking line of a leg is the path of nodes the paths port of `routing` gives, turned into positions by `walkingLine` of `packages/geo` from the node coordinates of the version (`RTE-19`). After planning, the published version is read again (`RTE-12`); if another was published meanwhile, the request is planned on the new one, and the instant of that check is stored and answered.

**What is stored.** `planning.route_request` holds the request as validated, the city version, the score versions, the planner configuration, the instant the Party leaves ("now" is the server's clock, read once) the settings of the module it was planned with and the outcome; `planning.offered_route` holds each Route with its leg lines and its check time. Neither says who asked. `rebuildOption` plans an option again from that record and the files of the version alone (`RTE-8`): with the planner configuration and the settings the record names, whatever today's are.

**A body the schema refuses** is answered `request.invalid` by the boundary, as on every endpoint, except for a Travel Mode that is not offered yet, which is `planning.travel-mode-not-offered`; `planning.invalid-request` is what the conversion refuses — a member listed twice, more pinned Places than the preselection keeps, a pinned Place that is no stop.

**Tests.** `pnpm test` runs the module against an in-memory town (`internal/testing/town.ts`) with the real planner pool; `internal/testing/breaking-planner.ts` gives a pool whose threads return breaking Routes. `apps/api/integration/planning.test.ts` and `planning-limits.test.ts` run the endpoint over the fixed town against the compose Postgres and object storage: ten identical answers, the rebuild from the stored record, the walking lines along edges of the graph, the limit, and no person record. `route-requests-whole-api.test.ts` sends the request through the whole API as `app.module.ts` wires it, with Firebase's own SDK against the Authentication emulator: no token, the token of a Guest up to the limit of that Guest and one over, and a forged token. The smoke test asks the running environment for a Route with no token.

### The suites that gate the planner

`tools/planner-suites` runs in `pnpm test`, and with it in the required check `Lint and tests` (ADR-0027, points 1 and 2):

- **Acceptance** — 1 200 generated problems from a fixed seed: the contract's generator, towns of up to 30 Places, and towns bent to show one thing (pins, Breaks, unknown hours, Territories, Dealbreakers, a budget of one Place, an edge to the second, each reason of "nothing fits"). Every option 0 to 4 must be accepted by the verifier; "nothing fits" may not be said where the verifier accepts a Route of one Place; floors on what the Routes cover keep the suite from passing empty. A failure prints the problem reduced, as a constant to paste into a test.
- **Reproducibility** — 60 problems, four options each, ten rounds in changing order on fresh copies, and three other orders of the candidates: the same bytes every time.
- **Broken planners** — one deliberately wrong planner per code the verifier can report, 25 in all: each must fail the acceptance suite and be caught under its code. A new violation code does not pass until it has its broken planner.

The suites add about a minute and a half to `pnpm test`; `ACCEPTANCE_CASES` and `REPRODUCIBILITY_CASES` are the levers.

### Planning for a Party

A Party of several members is planned by `planner-3` (`src/party.ts`, `src/option.ts`; `PTY-7`, ADR-0006, points 4 and 5). Every member's Dealbreakers are hard constraints for all, as for one person. What a member gets of a Route is one measure, `memberSatisfaction` of `packages/contracts/src/planning-party.ts`: the sum over its Places of what the member's liked and disliked themes give them. The search still weighs a Route by one number, so a Party with two or more members who like something is planned in rounds: the first round as before, each next one with the weights of the member the Route before served least grown by `party.leanPercent`; of the rounds the best by `partyRanking` is kept — the members with a stake from the least satisfied up, then the total. An option after the first leans first to the member the options before served least, among those some Place could serve. A Party of one, or one in which fewer than two members like anything, is planned exactly as `planner-2` plans it. `partyShares` tells, per option and member, the liked themes its Places are for, those it misses and who gets least: the client composes the option's line and tags from it (`apps/mobile/src/party/party-words.ts`), never a model. The Party suite of `tools/planner-suites` (`party.test.ts`) holds that over generated Parties no option breaks any member's Dealbreaker, and that the member who likes only what another rules out is named as the one who gets least.

## The Party

The module `party` (`apps/api/src/modules/party`, schema `party`) keeps an Outing as its Organizer planned it, with its Party: the Invitation token, the members — the Organizer by their person, the Participants by the SHA-256 of a member token their browser keeps —, their answers, the options last planned, the votes and the choice (`packages/contracts/src/party.ts`). Opening `/i/<token>` creates nothing; answering creates a member with no account and is counted as the costly class `invitation-answer`; the eleventh member is refused. The Organizer plans the options through `PLANNING_API.requestRoutes`, which stores them as any Route request; a recalculation discards the votes. The choice names a version the Organizer's device saved first, as any offered option is saved, so the Outing is a saved Route of their collection. Deleting the Outing deletes every answer and vote by cascade (`PTY-5`). The page `/i/<token>` is rendered on the server through `INVITATION_READER_KEY`, as a Route Page is, and its link is made on the address the web was opened on. Tests: `apps/api/integration/party.test.ts`, `apps/mobile/src/party/party.browser.test.tsx`, and `pnpm test:e2e:party` against a running environment with the fixed town.

## The planner on both engines

The same planning request must give the same bytes on the server's JavaScript engine and on the phone's (ADR-0006, point 9). `tools/engine-parity` proves it, and the pipeline job `Planner on both engines` runs it on every change:

1. `src/driver.ts` is bundled with `planner`, `verifier`, `routing` and the corpus into one script per engine, from the same TypeScript sources.
2. Each script answers every request of `corpus/problems.jsonl` and writes one line of canonical JSON per request — keys sorted, whole numbers only.
3. The two outputs are compared byte for byte. On a difference the job prints the first differing request with both results and fails.
4. The hash of each answer is compared with `corpus/expected.sha256`, so a change of the planner's answers is always a visible change of that file.

The corpus holds 488 requests. The first 360 are planned with `planner-1`, named in each, so that they keep their bytes whatever configuration is current: 166 as they were generated for the placeholder, and towns per scenario of the acceptance suite, two towns asked for the options 0 to 5, 12 and 40, two towns beyond the limit of the preselection, and ten requests with a way out. The `outing-*` and `now-*` requests that follow are planned with `planner-2`, the configuration of S1.1-11, and the `party-objective-*` and `party-conflict-*` requests after them with `planner-3`, which plans a Party in rounds (S1.11-01). `src/corpus.test.ts` fails when the answers stop exercising a constraint, so the corpus cannot go quiet.

**The phone's engine** is Hermes at the version the pinned React Native ships, named in `tools/engine-parity/hermes.json` by tag, commit and tree. No command-line binary of the virtual machine is published for it — the releases on GitHub stop at v0.13.0, and the npm package `hermes-compiler` holds only the compiler, which does not execute a script. So `scripts/build-hermes.sh` fetches the pinned commit, checks the commit and its tree, and builds the `hermes` binary without a device or an emulator. The pipeline keeps the binary in its cache until the pin changes. A test fails when React Native is upgraded and the pin is not.

To run the check on your machine (git, cmake and a C++ compiler; the build takes a few minutes, once):

```bash
pnpm engines:hermes
```

```bash
HERMES_BIN=.cache/hermes/hermes pnpm engines
```

**When the planner's answers change on purpose**, accept them and commit the file:

```bash
HERMES_BIN=.cache/hermes/hermes pnpm engines --update-hashes
```

**The corpus** was generated once from fixed seeds by `scripts/generate-corpus.ts` and is committed; the pipeline never generates it. It holds solo requests, Party-shaped requests and edge cases. To extend it, add entries in that script, run `pnpm --filter @promenade/engine-parity corpus`, then update the hashes.

`pnpm test` checks the hashes on Node.js alone and the comparison itself; the tests that need Hermes — the corpus on both engines, and a driver with a deliberately engine-dependent comparator that must make the check fail — run when `HERMES_BIN` is set, as in the pipeline job.

## Modules of the API

The convention — `index.ts` as the public interface, everything else internal — and the steps for adding a module are in [`apps/api/src/modules/README.md`](../apps/api/src/modules/README.md).

Around the modules:

- `platform/` — configuration, the database pool, the health endpoints, the mounting of the public web, the guard that says [who is asking](#who-is-asking), [the limits of requests](#the-limits-of-requests), the pool of planner threads, [the hourly tick](#the-hourly-tick-and-the-jobs-it-launches), [the durable workflows](#durable-workflows-and-the-worker);
- `ports/` — the `LanguageModel`, `SpeechSynthesis` and `SpeechRecognition` ports with their adapters, the `ObjectStore` port ([below](#files-the-object-store)), the `IdentityProvider` port ([below](#who-is-asking)), the `JobLauncher` port ([below](#the-hourly-tick-and-the-jobs-it-launches)), the `Notifier` port ([below](#notifications-the-outbox-and-its-channels)) and the `WebPages` port, through which the website Freshness Check reads a Place's own website ([above](#the-website-freshness-check-and-the-places-to-check-in-person)); every port has its fault-injecting double, registered in `ports/fault-doubles.ts`;
- `jobs/` — the batch jobs.

**A module owns a Postgres schema** named after it, and both its migrations and its code touch that schema only. How a module queries, shares a transaction with other modules and publishes domain events is in the same README; the rules for migrations are in [`apps/api/migrations/README.md`](../apps/api/migrations/README.md).

**Runtime rules of ADR-0024 that code must keep**, by review: no timer and no polling loop in the service; no work after the response is sent; the database is not queried periodically. The unit of work and the event bus help with the second: a transaction refuses to be used after its unit of work has ended, and every event handler is awaited before the request returns. `GET /health` queries the database and therefore must not be used as a periodic probe in the cloud; `GET /health/live` exists for that.

## The hourly tick and the jobs it launches

Nothing in the API runs on a schedule of its own (ADR-0024, rules 1–3). One scheduler job calls one endpoint once an hour, and the API dispatches whatever is due; the worker and the batch jobs it starts are entry points of the same image, which it launches and never waits for (ADR-0003, points 2 and 3). The code is in [`apps/api/src/ports/job-launcher`](../apps/api/src/ports/job-launcher) and [`apps/api/src/platform/scheduler`](../apps/api/src/platform/scheduler) (S1.3-07).

**The `JobLauncher` port.** `launch({ target, idempotencyKey })` starts `worker` or `job <name> [args]` and resolves once the execution has started. A launch is first recorded under its key in `platform.job_launch`: a second start with the same key within the window — an hour — finds it and starts nothing (`launched: false`); a start the platform refuses, or that does not start within thirty seconds, is recorded as `launch-failed`, and a start with its key may try again. The execution records its own start and its end with its exit status under the launch it finds in `PROMENADE_LAUNCH_ID` (`asLaunched`, called by `job.ts` and `worker.ts`); started by hand, a job names no launch and records nothing. `launchOf(launchId)` tells where a launch stands.

**Where an execution runs.** Beneath the port, one `JobExecutor` per environment. Locally it is a child process of the API's own container, `node dist/entrypoint.js job <name>`, detached and let go once it has started, with the API's environment and its output in the container's log (`local-job-executor.adapter.ts`). Not a container of its own: that would need the socket of the container engine inside the API's container, which would hand the API every project of the machine. The cloud's executor — an execution of a Cloud Run job — is S2.0-11's. `testing/` holds `FaultyJobExecutor`, which fails or never answers, and `RecordingJobExecutor`, which keeps what it was asked and can run an execution in a test's own process, not awaited by the start.

**The tick.** `POST /api/scheduler/tick`, with the scheduler's credential (`access: 'scheduler'`, [above](#who-is-asking)):

1. It claims its hour in `platform.hourly_tick` first: a call repeated or late within the hour does nothing at all and answers `already-ticked`.
2. Each task a module registered with `SchedulerRegistry` at an interval — `hourly`, `daily`, `weekly`, `monthly`, periods in UTC — that is due, because it never was dispatched or its period turned since (`platform.scheduled_task`), runs inside the request or has its job launched under the key `<task>@<hour>`. A missed hour is caught up by the next tick, once: a task is due by its own period, not by the number of ticks.
3. Each table of tasks a module registered names its rows that are due, in one statement, and each row's job is launched the same way; the module moves the row's next run. The Freshness Checks are such a table.

A launch that fails, or a task that throws, is recorded and stays due: the next tick tries it again, and the other work of the tick goes on. On an idle system a tick sends one statement to claim its hour, one to read the state of the tasks and one per table — nothing else (`hourly-tick.test.ts`) —, and each task it runs in the request sends its own: the outbox of notifications one statement that finds nothing waiting, and one more that records the task dispatched.

| Registered by            | What                                                              | When                         | As                            |
| ------------------------ | ----------------------------------------------------------------- | ---------------------------- | ----------------------------- |
| the places module        | the table of Freshness Checks                                     | each row at its own interval | `job freshness-check <check>` |
| the places module        | the daily refresh of the cities                                   | daily                        | `job city-refresh`            |
| the notifications module | the outbox: what a channel failed to take, and what was due later | hourly                       | in the request                |

**Launching by hand.** `POST /api/scheduler/launches` launches the worker or a job registered for launching — `environment-report`, `freshness-check`, `city-refresh`, `held-run-release` — and no other, with an optional key; `GET /api/scheduler/launches/:launchId` tells where it stands. The smoke test launches `environment-report` and the worker this way and waits for each to end with status 0.

**Locally** the service `cron` of `compose.yaml` stands in for Cloud Scheduler: the application's image running `docker/cron/hourly-tick.mjs`, which calls the tick a minute past every hour with `SCHEDULER_SECRET` — a local constant of `compose.yaml`, which the API is given too. A tick by hand, from the machine:

```bash
SCHEDULER_SECRET=promenade-local-scheduler-secret pnpm tick
```

`pnpm tick` follows `PROMENADE_API`, else `PROMENADE_API_PORT`, as the smoke test does, and prints the tick's report.

## Notifications: the outbox and its channels

A module tells someone that something happened through the outbox of the `notifications` module and nothing else (S1.3-08; ADR-0020, points 1, 2, 4 and 5). The code is in [`apps/api/src/modules/notifications`](../apps/api/src/modules/notifications) and [`apps/api/src/ports/notifier`](../apps/api/src/ports/notifier); the kinds and their payloads in [`packages/contracts/src/notifications.ts`](../packages/contracts/src/notifications.ts).

- **Written with the change.** `NotificationsApi.enqueue(tx, intent)` (`NOTIFICATIONS_API` of `modules/notifications/index.ts`) writes the intent to `notifications.outbox` in the transaction of the change that causes it. A change that is rolled back leaves no intent, so nobody is told of it. An intent is a kind, a recipient and a payload by the kind's schema — what happened and where to look, never a position and never words another person wrote —, and, for a reminder, a due time.
- **Delivered after the commit, in the same request or job.** A hook of the transaction sends the entry through the `Notifier` port once the transaction has committed, before the response (ADR-0024, rule 2): nothing runs after it.
- **Picked up by the hourly tick.** The module registers the task `notifications.outbox` (hourly, in the request): it sends what a channel failed to take and what was due later, at most fifty entries, stopping at the first failure of the channel, which the next tick tries again. An entry is claimed before it is sent, by one statement that skips what another process holds, so a tick and a request, or two ticks, never send it twice; a claim left by a process that died expires after ten minutes. Each sending counts an attempt and keeps the last failure; after 72 attempts — three days of ticks — an entry is no longer tried. A reminder is therefore accurate to the hour (point 5).
- **Only this module reaches a channel.** `.dependency-cruiser.cjs` refuses an import of `ports/notifier` from anywhere else (`api-notifier-only-in-notifications`), of its adapter past its index (`api-notifier-through-index`), and of the SMTP library outside the adapter (`api-smtp-only-in-notifier`).

**The kinds.** One so far, `run-held`: a run of the base that would have closed more Places, or changed a larger share of an area, than its limits allow is held for a Curator, and the Administrators are told (ADR-0031, point 12). Its e-mail names the run, how many Places it would have closed and the share of an area it would have changed, each with its limit, and the path of the console where it is released or discarded. Its words are texts of `packages/i18n` (`notifications.*`), in the language `NOTIFICATIONS_LANGUAGE` names (Russian by default): the readers are the Administrators of one deployment, whose language no record holds; a person's own language comes with their address (S1.8-01).

**The `Notifier` port** has the e-mail channel of ADR-0020, point 2: one SMTP adapter for every environment (`smtp-notifier.adapter.ts`, nodemailer), configured by `SMTP_URL` and `NOTIFICATIONS_FROM`. Locally it is the mail catcher (below). In the cloud the same adapter is pointed at a transactional provider's SMTP relay, its credentials in the address — `smtps://<user>:<key>@<host>:465` —, so no provider's SDK is needed: Resend sends 3 000 messages a month free, Brevo 300 a day. Sending to real addresses needs a domain the provider sends from, which is the owner's purchase (ADR-0020, Consequences); until then the cloud has no e-mail, and its entries wait in the outbox. Without `SMTP_URL` the channel refuses every message and the entries wait the same way. Push joins the port with its first sender — the adapter of Firebase Cloud Messaging in S2.0-11 and the device's token in S2.0-15 —, and the page itself is no channel: the app and the Invitation page read the current state from the API.

**Who is told.** `identity.person` holds no address of a person before S1.8-01, so the one recipient there is, `administrators`, is the address `PROMENADE_ALERT_EMAIL` names; without it an alert waits in the outbox, its failure saying why.

| Variable                 | What                                       | Local value                                |
| ------------------------ | ------------------------------------------ | ------------------------------------------ |
| `SMTP_URL`               | the SMTP server of the e-mail channel      | `smtp://mail:1025`, the mail catcher       |
| `NOTIFICATIONS_FROM`     | the sender                                 | `Promenade <notifications@promenade.test>` |
| `PROMENADE_ALERT_EMAIL`  | the Administrators' address, of the alerts | `administrators@promenade.test`            |
| `NOTIFICATIONS_LANGUAGE` | the language of the words, `ru` or `en`    | `ru`, the default                          |

**Tests.** `testing/` of the port holds `FaultyNotifier`, which fails, times out or answers slowly, and `RecordingNotifier`, which keeps what it is handed. `integration/notifications.test.ts` sends through the SMTP adapter to the mail catcher of the environment and fires the tick by hand: an intent is delivered right after its commit; a rolled-back change sends nothing; what a failing channel did not take is delivered by the next tick, once; an entry due later is not sent before its time.

## Durable workflows and the worker

Work that is slow, takes several steps and must survive a crash — the website Freshness Check today, Preparation from S1.4 — is a durable workflow of DBOS, run by the worker (S1.3-08; ADR-0012, points 1–4, 7, 8; ADR-0003, point 2). The code is in [`apps/api/src/platform/workflows`](../apps/api/src/platform/workflows); only that folder imports the library (`.dependency-cruiser.cjs`: `api-workflow-library-only-in-platform-workflows`), pinned to exactly `@dbos-inc/dbos-sdk` 5.7.0 in `apps/api/package.json` and upgraded deliberately (ADR-0026, point 6).

**What a module writes.** A workflow is a `WorkflowDefinition` — its module, its name, and a body that is a fixed sequence of `steps.run(name, work)` — registered with `WorkflowRegistry` in `onModuleInit`, as tasks are registered with the tick. The library stores the result of every step, so a worker killed in the middle and started again continues after the last step that completed; a step it was killed in runs again, so a step writes what it writes so that writing it twice changes nothing — a file under the hash of its content (ADR-0012, point 8). Inputs and results are JSON. A module starts workflows with `WORKFLOW_STARTER.enqueueAndStart([{ module, workflow, workflowId, input }])`:

1. Each start is enqueued on its module's queue (the queue is named after the module) under its identifier, through a client of the library opened for the call on the API's own connection — the pooler in the cloud, one transaction per enqueue — and closed before the call returns: the API holds no connection to the queue afterwards. A start whose identifier was enqueued before — waiting, running or done — is that execution and enqueues nothing (ADR-0012, point 2).
2. The worker is launched through the `JobLauncher` port under the key `workflows:<hash of the identifiers>@<minute>`: concurrent starts of the same workflows are one launch, other workflows get a worker of their own, and the same ones started a minute later get a worker again, which finds them done or finishes what a killed worker left.

**The worker** (`worker.ts`, `drain.ts`) launches the library on the direct connection (ADR-0012, point 4) with every workflow the modules registered, recovers what a killed worker left running, dequeues what waits, and returns once no execution of a module's queue is waiting, running or delayed; then it shuts the library down and exits with 0, holding no connection. While it has work it looks at the queues every half second, and every module's queue runs four executions at once. Nothing polls while there is no work: no worker runs then. On an empty queue it starts, finds nothing and exits:

```bash
docker compose run --rm worker
```

- **One worker at a time.** A worker holds a Postgres advisory lock on a connection of its own for its whole life; one started meanwhile waits for it, then drains what is left — what was enqueued while the first was stopping, or nothing. That is what lets every worker record its executions under one executor (`promenade-worker`), so that a worker started after one was killed recovers its executions — the killed process's connection, and its lock, end with it. Workers side by side, for the volume of Preparation, would each need an executor of their own and the recovery of the dead ones.
- **The version of the code.** The library runs an execution only on a worker of the version it was enqueued for, and recovers only those of its own: `WORKFLOWS_VERSION` in `workflows-settings.ts` is written by hand, raised when a change to the steps of a workflow would replay wrongly over an execution begun on the old ones. An execution the worker cannot run — of a workflow no module defines any more, or of another version — is counted as stranded in its log and does not keep it running.

**The tables** are the library's own, in schema `workflows` of the product database — the state of every execution, the result of every step, the queues. They belong to `platform/workflows`, no module reads them, and no migration of ours touches them: the `migrate` entry point has the library create or upgrade them after the migrations of the modules (`migrateWorkflowTables`, `DBOS.migrate`), so that the API can enqueue before any worker ran, and the worker's launch checks them again.

**Tests.** `integration/workflows.test.ts` runs the worker's own drain in processes of its own (`testing/test-worker.ts`, run by Node.js alone) over a test workflow of five steps, each writing its output under the hash of its content (`testing/five-step-workflow.ts`): ten concurrent starts with one identifier enqueue one execution and launch one worker; a worker killed at each of the five steps — after the step wrote its output and before the library recorded it — and started again finishes with the five outputs and nothing more, only the step it was killed in run twice; two workers started at once run one after the other, each step once; an idle worker exits with 0 and leaves no connection, and the starter leaves none once it returns.

## The boundary of the API

What every request and every answer of the API goes through (ADR-0025). The code is in [`apps/api/src/platform/http`](../apps/api/src/platform/http).

**Endpoints are defined once, in `contracts`.** [`packages/contracts/src/endpoints.ts`](../packages/contracts/src/endpoints.ts) holds each endpoint: method, full path, the schemas of its path parameters, query, body and answer, and its error codes. A handler is bound to its definition and takes the method, the path and the status from it:

```ts
@Controller()
export class CompatibilityController {
  @Contract(compatibilityEndpoint)
  report(@Input() input: InputOf<typeof compatibilityEndpoint>): CompatibilityReport { … }
}
```

- **Validation.** Before the handler runs, the path parameters, the query and the body are parsed with the endpoint's schemas; `@Input()` gives the parsed values. The query is strict: a parameter the endpoint does not know is an error. Outside production (`NODE_ENV` is not `production`) every answer is also checked against its schema, so a handler that drifts from its contract fails its tests.
- **Errors.** Every error answer is `{ "error": { "code", "message" } }` (`errorEnvelopeSchema`). A module raises `new ApiError(code, message)`; the code must be in the registry, `errorCodes` in [`packages/contracts/src/errors.ts`](../packages/contracts/src/errors.ts), and its HTTP status is in [`error-status.ts`](../apps/api/src/platform/http/error-status.ts) — a code without a status does not compile. What the framework raises itself (no such route, a body that is not JSON or is too large) gets a code by its status; anything else is `server.unexpected`, with the detail in the log and never in the answer. The message is for developers; people see a text the client chooses by code.
- **Adding codes.** An area keeps its codes beside its schemas — the planning codes are `planningErrorCodes` in `planning.ts` — and adds the list to `errorCodes`. Then give each code its status.
- **The client's version.** Every request of a client carries `x-promenade-client: <kind>/<major.minor.patch>`, kind `mobile`, `web` or `console`. Below the minimum for its kind the answer is `client.update-required` (426), from every endpoint, before validation; without the header it is `client.version-missing`, unreadable `client.version-invalid`. The minimums are `MINIMUM_CLIENT_VERSION_MOBILE`, `MINIMUM_CLIENT_VERSION_WEB` and `MINIMUM_CLIENT_VERSION_CONSOLE` (default `0.0.0`); `GET /api/compatibility` tells them. Each client asks it once when it starts and shows a plain "update required" message for that code, in the language of the interface.

**Exempt from the version header**, and the complete list:

| What                                                              | Why                                                                                                                                |
| ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `GET /health`, `GET /health/live`                                 | called by the platform and by people, not by a client; marked `clientVersion: 'exempt'` in `contracts`                             |
| Pages of the public web and their link previews                   | rendered on the server for a browser or a messenger's robot, which send no header; they are served outside the API's routes        |
| The scheduler's endpoints: the tick, a launch and where it stands | called by the scheduler and by whoever operates the environment, with the scheduler's credential; marked `clientVersion: 'exempt'` |

`GET /health` answers 503 with its own report when the database is not ready: a report, not an error, so it is not in the envelope.

**Proofs.** `apps/api/src/platform/http/boundary.test.ts` starts the whole API, checks that the routes are exactly the endpoints of `contracts`, and on every endpoint provokes a validation error, an "update required" answer and a missing header; each answer must parse as the envelope with a code of the registry.

**The OpenAPI document** is generated from the endpoints: `pnpm openapi` writes [`docs/api/openapi.json`](api/openapi.json), and `pnpm lint` fails when the committed file differs from what the schemas give. Commit it with the schema change.

## Who is asking

**Who may call an endpoint** is part of its definition in `contracts`: `access` is `public`, `person` or `internal`, and `public` is what an endpoint is unless it says otherwise. A request carries its token as `Authorization: Bearer <Firebase ID token>`. `AuthenticationGuard` ([`apps/api/src/platform/auth`](../apps/api/src/platform/auth)) decides at the boundary:

- a token that is sent is verified on every endpoint — a forged, expired or unreadable one is answered with `access.unauthenticated`, on a public endpoint too;
- `public` is served with or without a token, and a request without one never reaches the identity provider;
- `person` needs a valid token;
- `scheduler` serves the request that carries the scheduler's credential in the header `x-promenade-scheduler` — the configured `SCHEDULER_SECRET`, compared in constant time — and refuses anyone else with `access.refused`, a person with every role too; with no secret configured it refuses everyone. S2.0-11 checks the identity token of the cloud's scheduler in its place.
- `internal` serves a person who holds one of the roles the endpoint names (`roles` beside `access`; an internal endpoint with no role, or a role on another endpoint, is refused when it is defined), and refuses anyone else — no token, a Guest, a person with no role or with another one — with `access.refused` (403). Every refusal is logged as one line: the operation, its method and path, the roles it needs, who asked — nobody known, or the person as the first 16 hex digits of a hash of their identifier, with the roles they hold — and the time (`ACC-9`).

A handler reads the caller with `@Caller()` — the person's identifier, or `null`, and the network address of the request, which is held for the length of the request only. The guards of every route run in the order `app.module.ts` imports their modules: the client's version, who is asking, then the limits of requests; `apps/api/src/guards-order.test.ts` fails when a line moves there.

**The provider is behind a port**, `IdentityProvider` ([`apps/api/src/ports/identity-provider`](../apps/api/src/ports/identity-provider/identity-provider.port.ts)): `verifyToken`, `createCustomToken`, `link`, `deleteUser`. One adapter serves Firebase Authentication and its emulator, by `FIREBASE_PROJECT_ID` and `FIREBASE_AUTH_EMULATOR_HOST`; it loads the SDK at the first token and obeys its settings, not the environment of the process. The emulator checks no signature, so it is named in the local environment only. A refused token is a `TokenRefusedError`; a provider that could not be asked is an `IdentityProviderError`, answered as `server.unexpected` and never as a refusal. A token is verified without asking Firebase whether it was revoked, so the token of a deleted user lives until it expires, within the hour. Neither a token nor a person's identifier is logged.

**Internal roles live in the database** (S1.3-05; ADR-0007, point 5): `identity.internal_role` holds each grant of `curator`, `moderator` or `administrator` with who granted it and when, and who revoked it and when; a person holds a role while a grant of it is not revoked. The guard reads them on every internal request through `INTERNAL_ROLES` — an interface of `platform/auth` that the identity module implements — so a revoked role stops at the next request, whatever the token says. After the transaction that changes them, the roles are mirrored into the custom claims of the person's account (`{ roles: [...] }`, `IdentityProvider.setInternalRoles`); the console reads the claims only to draw itself, and a failed mirror is logged, never undone. The first roles are granted by the owner with `job grant-roles <account> [roles…]` — the account by its identifier, or by its address, which the provider looks up (`findPersonByAddress`), since `identity.person` holds no address; with no role named, it grants `administrator` and `curator`.

**The audit log** (`identity.audit_entry`; `AUDIT_LOG` of the identity module) holds one entry for every action of the console and every grant or revocation of a role, written in the transaction of the action: who — a person or a job —, the action (`packages/contracts/src/audit.ts`), the entity, what changed before and after (a value over a kilobyte is kept as its size), and when. It is append-only: the application's role has no right to update, delete or truncate it, and a trigger refuses the three to any role, the owner of the table too (`integration/console.test.ts`). An action that is refused writes no entry.

**A person record appears at the first remembered action** (ADR-0019, point 1). Verifying a token writes nothing, and asking for a Route is not a remembered action. A module that must remember something — a saved Route, a Correction, an answer to an Invitation — calls `ensurePerson(tx, caller.personId)` of the identity module (`IDENTITY_API`) in the unit of work of that action; it is idempotent and safe under concurrent calls. `identity.person` holds the identifier Firebase gave the user, the registered flag and the creation time, and nothing else.

**In tests**, `ports/identity-provider/testing` holds `InMemoryIdentityProvider`, which also signs Guests in and expires and revokes tokens, and `FaultyIdentityProvider`, which fails, times out or slows any operation; `platform/auth/testing/start-api-with-identities.ts` starts the whole API with one of them. The promises of the port are one suite, `testing/identity-provider.contract.ts`, run against the in-memory provider in `pnpm test` and against the Firebase adapter with the compose emulator in `pnpm test:integration`. Integration tests remove the emulator users they created and no others.

## The limits of requests

The code is in [`apps/api/src/platform/rate-limits`](../apps/api/src/platform/rate-limits) (ADR-0028). A limit is "at most `maxRequests` in every `windowSeconds`" and attaches to the caller: the person a verified token names, or, without a token, the network address cut to its first 24 bits (IPv4, also when carried in an IPv6 address) or its first 48 bits (IPv6). The full address goes no further than `limitKeyOf`: it is never written to the database or to a log. A caller whose address is not known shares the one key `unknown`. Behind a proxy the address is right only when `TRUSTED_PROXY_HOPS` says how many proxies stand in front of the API: none locally, one in the cloud.

**Cheap endpoints are limited in the process.** `RateLimitGuard` keeps a token bucket per caller and class of endpoint. Every endpoint under `/api` is of the class `cheap`; the health checks are not limited, and the limiter does not query the database for them. The buckets live in memory, hold no timer, forget a caller once its bucket is full again, and hold at most 100 000 callers. With one instance the limit is exact; with more it is approximate.

**Costly requests are counted in the database, in the transaction that does the work.** A module injects `CostlyRequests` by `COSTLY_REQUESTS` and calls `count(tx, requestClass, caller)` in its unit of work. One statement adds one to the caller's row of `platform.costly_request_count` for the current window and holds the row until the transaction ends, so the count is exact under concurrent requests and a request that was rolled back did not count. The request one over the limit is refused, and its unit of work can only be rolled back. A handler whose work is long calls `check(requestClass, caller)` first, which only reads, does the work outside any transaction, and counts in the short transaction that stores the result: this is what a Route request does. Windows are fixed and aligned to the epoch; the ones that ended are removed by the first request a caller counts in a new window, with no job. A new class is added to `costlyRequestClasses` and given its limit in `configuredLimits`.

**Over a limit the answer is always `request.too-many`** (429), with `retryAfterSeconds` in the envelope and the `Retry-After` header. Each refusal is counted in the process by class and kind of key (`RateLimitRefusals.snapshot()`) and written as one log line, `rate-limit.refused class=… key=person|network retry-after=…`, with no identifier and no part of an address.

**Changing a limit without a release.** The API starts with `RATE_LIMIT_CHEAP_MAX_REQUESTS`, `RATE_LIMIT_CHEAP_WINDOW_SECONDS`, `RATE_LIMIT_ROUTE_REQUESTS_MAX` and `RATE_LIMIT_ROUTE_REQUESTS_WINDOW_SECONDS`. A row of `platform.rate_limit` with `limit_id` `cheap` or `route-request` takes precedence; deleting it returns to the configuration. The counter reads the row in the statement that counts, so it holds from the next request. The limiter reads the table at most once in 30 seconds, on a request, and keeps the last limits it read when the database cannot be reached.

```sql
INSERT INTO platform.rate_limit (limit_id, max_requests, window_seconds)
VALUES ('route-request', 20, 3600)
ON CONFLICT (limit_id) DO UPDATE
  SET max_requests = excluded.max_requests,
      window_seconds = excluded.window_seconds,
      updated_at = now();
```

**Proofs.** The tests beside the code run under `pnpm test`; `apps/api/integration/rate-limits.test.ts` runs against a real Postgres under `pnpm test:integration` — ten concurrent requests of one caller, a rolled-back request, and the assertion that no full network address is found in any table of `platform` or in any log line.

## The journal and saved Routes

What a person does without a network is kept on the device and delivered to the server exactly once (`OUT-16`, `NFR-9`; ADR-0017, points 1 and 2). Saving a Route is the first action that travels this way (S1.2-01); edits, Outings, Visits, ratings and Corrections join as the steps that build them register their handlers.

**The envelope** is defined in `packages/contracts` (`journal.ts`, `journal-sender.ts`): the device's identifier, a stream, a sequence number, the type and version of the entry, the Outing, and a payload. No entry type has a field that can hold a coordinate — its schema refuses one — so a position never leaves the device in the journal.

**On the phone** (`apps/mobile/src/journal`). The journal is three tables of the device database (step 3 of `migrations.ts`): `journal_device` with the identifier the device gave itself, `journal_stream` with the last sequence number of each stream, and `journal_entry` with every entry not yet acknowledged. `appendJournalEntry` writes an entry inside the caller's transaction, so an action and its entry are written together or not at all. `sendJournal` sends the oldest entries, at most 100 a batch, in order per stream, and removes an entry only once an acknowledgement says the server applied it. `startDeviceJournal` runs it while the application is in the foreground and only then: at once when an entry is written, and after a failure with a back-off that starts at 2 s and doubles up to 5 min. The Guest is made (`ensureGuest`) before the first batch. `DeviceDatabaseProvider` starts the sender once the database has opened, sends what an earlier run left, and connects the journal to the saved Routes before any screen sees the database.

**On the server** (`apps/api/src/modules/journal`). `POST /api/journal` takes a batch with the person's token. For each person, device and stream it applies the entries above the stream's high-water mark (`journal.stream_mark`), in order, in one unit of work with advancing the mark, and ignores anything at or below it: a batch sent again, or after an acknowledgement that never arrived, changes nothing. The journal applies no entry itself: the module that owns a type registers its handler through `JOURNAL_API` in `onModuleInit`. An entry the intake cannot apply stops its stream and is named in the acknowledgement with its code — `journal.entry-kind-unhandled` for a type with no handler yet, `journal.entry-version-unknown`, `journal.entry-invalid`, or the owning module's own code — and waits in the device's journal, while the other streams go on. The record of the person is made in the unit of work of the first entry applied.

**Saved Routes** (`EDT-6`, `EDT-8`). The planning module keeps `planning.route`, `planning.route_version` — every version with its parent, never changed or removed — and `planning.saved_route`, the collection. An entry names an option by its stored Route request and its number, and the server makes the version from that record. The same version again changes nothing; two devices that diverge from one version leave both, and the later is current (`currentRouteVersion` of `contracts`, the same rule on the device); the later rename stands; a deleted Route leaves the collection and keeps its versions. `GET /api/routes` and `GET /api/routes/:routeId/versions/:versionId` read them. On the phone a save writes the version, the row of the collection and the journal entry in one transaction (`apps/mobile/src/routes/collection/device-collection.ts`), so a saved Route opens with no network (`ACC-2`). The web build has neither a device database nor a journal (the owner's decision of 4 December 2026): it keeps saved Routes in the browser's local storage under `promenade.routes`, with what has not reached the server under `promenade.routes.pending`, and sends each action straight to `POST /api/routes/actions`, which applies it as the same entry would be applied; the Guest is made before the first send.

**Editing a saved Route** (`EDT-1…5`, `EDT-8`; ADR-0009, point 5, as amended on 6 December 2026). A Route offered by the server carries `travel` (`routeEditGroundSchema` of `contracts`): its planning problem reduced to its stops and a few spare Places, with a complete matrix of travel times among them and its start and finish, kept in `planning.offered_route.travel`; a version saved from it keeps it. With it the device — and the browser — removes, moves, pins, unpins and replaces a Place with no network: `apps/mobile/src/routes/editing/engine` runs the planner's editing code (`packages/planner/src/editing`) and the verifier, keeps the new version naming its parent, and writes the entry "Route version edited" with the operation, by Place identifiers and positions, and the Route it reached. The server replays it with the same code in a thread of its planner pool (`RouteEditingService.replay`) and refuses an entry whose Route differs (`planning.route-edit-mismatch`). Adding a Place from the map, a Custom Place and a rebuild around the pinned Places need the city: the device asks `POST /api/routes/edits`, which computes the edit on the version sent — on the version of the city the Route was planned on, published now or kept since (S1.3-07), so that a Route saved or copied before a refresh stays editable — keeps it in `planning.route_edit` for nobody, and answers with its identifier; the entry adopts it by that identifier (`op: 'adopt'`), so the point of a Custom Place never travels in the journal. A Place from the map is any Place of the city a Route may stop at: a tap on the map asks `POST /api/cities/:cityId/places/near` for the Places of the published version around the point, and the sheet lists those the version of the city the Route was planned on holds (`shown-version.ts`, `foundNear`) — a newer version of the city is said, not mixed in — with the spare Places of `travel` below them, which need no network to be chosen; the server adds a Place `travel` does not hold with its travel times and keeps it in the ground of the next edits, and answers `planning.unknown-place` for one the version of the city does not hold. A version saved before S1.2-02 carries no `travel`, and neither does a copy taken from a Route Page: every edit of it is asked of the server, which fills it in from the stored request and the published city, each Custom Place of its stops a candidate of its own at the node its point snaps to, pinned as the version pins it. The server draws both legs of a Custom Place it adds, from that node. An edit may break a rule: the version lists what it breaks with its size, as the verifier says (`EDT-1`). A rebuild plans on the published version and moves the Route onto it: the edit names the versions it was computed with (`versions` of `routeEditedSchema`), and the version it makes names them in place of its parent's. A pinned Place the published version no longer holds — closed for good, hidden, merged or split — is not dropped: it stays a stop, a candidate as the Route's own version had it, at the node of the published streets its point snaps to, and the Route names it `permanently-closed`. The screens are `apps/mobile/src/routes/saved` — the collection (the Routes tab), the Route, its editing sheets and its versions.

**Walking lines of an edit made on the device** (`RTE-19`; ADR-0009, point 5). An edit the device computes gives each leg it makes no line: the map draws that leg straight, and its row and the Route's walk say its walking time from the version's travel times, never the length of the straight segment — the matrix holds seconds only, and no speed is known to the client. Once the server holds the version — its entry acknowledged in the journal of a phone, its action answered as applied on the web — the collection reads it back through `GET /api/routes/:routeId/versions/:versionId` and takes the server's line of each leg it held without one into the version it keeps, in place: nothing else of the version changes, and no version and no entry is made (`takeLines` of `RouteCollection`, `apps/mobile/src/routes/collection/server-lines.ts`). On a phone the journal's sender runs it after every pass that removed entries (`thenWhenAcknowledged`), on the web the collection after every action applied; a read that fails is made again when the Route is next opened, which also brings the lines to a version made before S1.2-07. A Route screen that shows the version redraws (`onLinesTaken`). The finish of a Route is a return («Возврат», "Return") exactly when the start and the finish of its request are one point, on the Route screen and on the request screen, and on a Route Page when the two ends its read carries are one point; a leg of no time and no length has no row. The web build loads every screen with its first page (`asyncRoutes: { web: false }` of the `expo-router` plugin in `apps/mobile/app.json`): with screens loaded as they are opened, the Routes tab could not open once the network is gone.

**Route Pages and copies** (`EDT-7`, `CAT-1`, `RTE-19`; ADR-0007, point 2). Every Route the server holds has a page at `/r/<pageId>`, where `pageId` is a UUID the database draws when it first keeps the Route (`planning.route.page_id`), not the Route's own identifier, which a device chose. `GET /api/routes/:routeId/page` tells a person the page of a Route of their collection, and answers `planning.route-unknown` while the server does not hold it: a Route saved on a device and not yet delivered has no link to share, and the Route screen offers the link once it has one. `GET /api/route-pages/:pageId` reads the page without a token: `sharedRouteOf` of `contracts` makes it of the current version — no request, no rule it breaks, nothing "why it is here" tells of the Party but a pin, and no start or finish taken from the person's position, nor the leg that touches it, nor that leg's time — with the date of its edit and the time zone of its city, whose clock tells its times; a deleted Route answers `planning.route-page-deleted` (410), an unknown page `planning.route-page-unknown` (404). A copy travels as the entry "Route copied" (`route.copied`), in the journal of a phone or to `POST /api/routes/actions` from the web: it names the page and the version the page showed, and the server makes the copy's version itself with `copiedVersionOf`, as the device did, under a request of its own made of the Route alone, since a version's request belongs to the person who asked. The copy shares nothing with the original afterwards; a copy of a version of a deleted Route is still taken, for a device that was offline when it was deleted.

**The Route Page on the web** is `apps/mobile/src/app/r/[pageId].web.tsx`, rendered on the server inside the API's process: its loader and its `generateMetadata` read the page through the reader the API puts on `globalThis` (`ROUTE_PAGE_READER_KEY` of `contracts`), not over HTTP, so that the limits of requests do not count the server asking itself. The HTML a messenger fetches holds the title, the stops in order in the description, and `og:image` at `/r/<pageId>/preview.png` — a PNG of 1 200 × 630 of the walking line and the numbered stops on the map's ground colour (`apps/api/src/platform/public-web/route-preview.ts`), drawn by `@resvg/resvg-js`. Stops that would cover one another are moved apart as the map of the application moves them (`spreadApart` of `geo`), so that every number is read. resvg skips a WOFF2 font without a word, so the API decompresses the repository's WOFF2 fonts of the numbers with `wawoff2` into a temporary folder once, when it starts; the folder of the fonts is `PREVIEW_FONT_DIR` (the image copies `design/assets/fonts/unbounded` to `/app/fonts/unbounded`; from sources it defaults to the repository's). The picture is served by the public web's mount, outside the API's routes, with `cache-control: public, max-age=300`, and no limit of requests counts it. A phone opens the same page in the application (`[pageId].tsx`), which asks the endpoint.

**Handing a Route over** (`EDT-9`; ADR-0032). `packages/geo/src/handover` turns what a Route Page shows into a link for Yandex Maps, Google Maps and Apple Maps, each a small function behind `LinkTarget` with how many points one link holds as data — Google's three waypoints in a phone's browser from its documentation; ten for Yandex and five for Apple are starting values until S1.2-06 counts them on the phones — and into GPX 1.1 and KML files, from the stops alone: a point taken from the position never leaves. The sheet `apps/mobile/src/handover/HandoverSheet.tsx` offers them on the Route screen, with the link of the Route Page, and on the Route Page; a Route a link cannot hold whole is said to go in parts before the first link opens. What the system does is behind `HandoverSystem`: on a phone a link goes to the operating system, a file to the share sheet (`expo-sharing`, from the cache of `expo-file-system`) and the link to the clipboard or the share sheet; in a browser a link opens in a new tab and a file is downloaded.

**Tests.** `pnpm test` holds the sender against a fake server that drops, duplicates and reorders acknowledgements (`apps/mobile/src/journal/journal.test.ts`), the two collections over a real SQLite and a storage double, and the intake and the saved Routes with in-memory doubles. `apps/api/integration/saved-routes.test.ts` sends both ways through the whole API, against the compose Postgres with tokens of the Authentication emulator; `apps/api/integration/route-editing.test.ts` edits saved Routes of the fixed town there — replayed edits, adopted ones, a Place of the city that is no spare found near its point and added, an edit past the budget, a version saved without `travel`, both legs of a Custom Place drawn, and a copy holding a Custom Place edited every way. The web walk `save-phone` of `pnpm test:e2e:web` saves the first Route in a browser that has never been here: the save makes the Guest in the emulator and exactly one person record, the server holds the Route once, and with the network off the browser still holds it whole, opens it from the Routes tab and removes a Place, whose new leg is drawn straight and said by its time; back online the server holds the very version the browser computed, the browser takes in the server's line of that leg, measures the leg and the Route along it, and the GPX and KML files it saves trace it. It then adds a Custom Place past the budget and sees the violation, taps the map where a Place of the city stands that the version neither visits nor offers as a spare and adds it through the server, lists the versions, renames the Route and deletes it, whose versions stay.

### The exactly-once suite

`tools/journal-suite` drives the phone's own code — `send.ts`, `append.ts` and the device's migrations, in a Node.js process of its own per phone over a SQLite file — against the API of the compose environment, through a proxy that drops, delays, repeats and cuts requests. It kills the phones with SIGKILL before the server has the batch, after it has applied it and after the answer, and kills the API's container while it handles a batch and starts it again. Each script is generated from its seed: saves, new versions, edits computed as the device computes them — removing, moving, pinning, unpinning and replacing a Place, which the server must replay to the same Route —, copies of a Route another person shared, renames and deletes of Routes, on one phone or on two phones of one person, a Guest made directly in the Authentication emulator. After each script the server must hold every action exactly once; one loss or one duplicate fails the suite. The kinds of entry come from a registry (`src/registry.ts`): the step that builds a new handler adds its kind there. Beside it, `src/server-lines.suite.ts` runs one phone in the test's own process — its database, journal, saved Routes and editing — against the same API: an edit made with no network takes in the server's walking lines once the journal is acknowledged, and nothing else (S1.2-07).

```bash
docker compose up --build --wait
docker compose run --rm job fixed-city
pnpm test:journal
```

| Variable                                             | Default          | What it chooses                                                                             |
| ---------------------------------------------------- | ---------------- | ------------------------------------------------------------------------------------------- |
| `JOURNAL_SUITE_SCRIPTS`                              | `200`            | how many scripts are run                                                                    |
| `JOURNAL_SUITE_SEED`                                 | `1`              | the seed of the first script; the next ones count on from it                                |
| `JOURNAL_SUITE_SERVER_KILL_PERCENT`                  | `10`             | how many scripts in a hundred kill the API                                                  |
| `JOURNAL_SUITE_COMPOSE`                              | `docker compose` | the command that runs Compose for the environment; the suite kills and starts `api` with it |
| `PROMENADE_API_PORT`, `PROMENADE_FIREBASE_AUTH_PORT` | `8080`, `9099`   | where the API and the Authentication emulator answer                                        |

A failure names each failed script by its seed, with what was lost or duplicated. Repeat one alone with its seed:

```bash
JOURNAL_SUITE_SEED=137 JOURNAL_SUITE_SCRIPTS=1 pnpm test:journal
```

Two hundred scripts take about three minutes on a developer's machine. The suite kills and starts the service `api` of the compose project the environment names (`COMPOSE_PROJECT_NAME`), so it is not run against an environment someone else is using. The pipeline runs it in the `Compose smoke test` job, after the integration tests. With nothing running, `pnpm test` runs the same scripts against a stand-in of the intake (`src/suite.test.ts`; `JOURNAL_SUITE_SELF_TEST_SCRIPTS`, 30 by default), which proves that the suite injects every fault it names and fails on one loss or one duplicate.

## Files: the object store

Every file the system writes or serves goes through the `ObjectStore` port, [`apps/api/src/ports/object-store`](../apps/api/src/ports/object-store/object-store.port.ts) (ADR-0010). A module injects it by its token and never sees the S3 client:

```ts
constructor(@Inject(OBJECT_STORE) private readonly files: ObjectStore) {}

const stored = await this.files.put({
  bucket: 'private',
  prefix: 'narrations',
  content: audio,
  mediaType: 'audio/mp4',
  extension: 'm4a',
});
const link = await this.files.signedLink(stored.key);
```

- **Two buckets.** `public` for what anyone may fetch (maps, glyphs, sprites, photos); `private` for what is gated or ours alone (Narrations, dumps).
- **The store names the object**: `<prefix>/<SHA-256 of the content>[.<extension>]`. The same content is the same object, so `put` is idempotent — `written: false` says that nothing was sent — and an object never changes. Keep the returned `key` and `sha256`; a device verifies the hash after download.
- **Links.** `publicLink(key)` is permanent. `signedLink(key, lifetime)` works without credentials for about a day by default; each call issues a fresh one, which is how a download that outlived its link resumes. Both are computed, no server is asked.
- **Also:** `head`, `get` with a byte range, `delete`, `list` by prefix in pages.
- **Whole objects in memory.** `put` and `get` take and return bytes, not streams. That fits Narrations, photos and map parts; the first file that does not fit — a database dump — adds a streaming operation to the port.

One adapter serves every environment: the standard S3 client against SeaweedFS locally and Cloudflare R2 in the cloud, by configuration.

| Variable                                                       | Meaning                                                                                                                                                                |
| -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `OBJECT_STORE_ENDPOINT`                                        | where the API reaches the store                                                                                                                                        |
| `OBJECT_STORE_LINK_ENDPOINT`                                   | the address of the store as devices see it, for signed links; defaults to the endpoint. A signature covers the host, so a link signed for one address fails on another |
| `OBJECT_STORE_REGION`                                          | `auto` unless the provider says otherwise                                                                                                                              |
| `OBJECT_STORE_ACCESS_KEY_ID`, `OBJECT_STORE_SECRET_ACCESS_KEY` | the credentials; in the cloud they come from the secret store, never from a file of the repository                                                                     |
| `OBJECT_STORE_PUBLIC_BUCKET`, `OBJECT_STORE_PRIVATE_BUCKET`    | the names of the two buckets                                                                                                                                           |
| `OBJECT_STORE_PUBLIC_BASE_URL`                                 | the address under which the public bucket is served                                                                                                                    |

**In tests**, `ports/object-store/testing` holds two doubles: `InMemoryObjectStore`, which keeps the promises of the port with nothing running, and `FaultyObjectStore`, which wraps a store and can be told to fail, to time out or to answer slowly:

```ts
const files = new FaultyObjectStore(new InMemoryObjectStore());
files.inject('put', { kind: 'fail' }); // the next put fails
files.inject('get', { kind: 'slow', delayMs: 200 }, Infinity);
files.injectAll({ kind: 'time-out', afterMs: 30_000 }); // the store is gone
```

The promises of the port are one suite, `testing/object-store.contract.ts`, run against the in-memory store in `pnpm test` and against the S3 adapter with the compose storage in `pnpm test:integration`; a new adapter or double runs it too.

## Schema migrations

Rules, naming and where migrations run: [`apps/api/migrations/README.md`](../apps/api/migrations/README.md).

To add one, create `apps/api/migrations/<UTC time, 17 digits>_<module>_<what-it-does>.sql`. The time is `YYYYMMDDHHmmssSSS`:

```bash
date -u +%Y%m%d%H%M%S000
```

It is applied the next time the environment starts, or at once with:

```bash
docker compose run --rm migrate
```

## Integration tests

`pnpm test` needs nothing running. What can only be shown against a real service lives in `apps/api/integration/` and runs with:

```bash
docker compose up --wait postgres object-storage firebase-auth
```

```bash
pnpm test:integration
```

Each test file creates a database of its own on the compose Postgres and drops it afterwards, so the tests see what a fresh volume sees and never touch the `promenade` database. Every run of `pnpm test`, `pnpm test:integration` and `pnpm test:journal` keeps its temporary files in one folder of its own, `promenade-test-run-*`, named in `TMPDIR` for every worker and every process a test starts, and removed when the run ends (`vitest.temporary-folder.ts`): the temporary files of the machine may be its memory. What is worth keeping between runs is kept elsewhere — the spatial extension of DuckDB in `DUCKDB_EXTENSION_DIR`, else DuckDB's own folder under the home directory. The object-store tests write under a prefix of their own, `integration-test/` and `contract-test/`, in the two local buckets. In the pipeline they run in the `Compose smoke test` job, after the smoke test.

## Recorded responses

Language models and speech services are paid, so nothing automatic ever calls them (ADR-0027, point 12). In the local environment and in every test the three ports are served by adapters that replay recordings from `apps/api/recordings/`:

```
recordings/
  language-model/<key>.json
  speech-synthesis/<key>.json  +  <key>.m4a
  speech-recognition/<key>.json
```

`<key>` is the SHA-256 of the request in canonical JSON (object keys sorted). For speech recognition the request is identified by the hash of the audio, its media type and its language, so that the recording stays small.

A recording is a JSON object. The adapter reads `response`; `request` and `note` are for people:

```json
{
  "note": "where this recording came from",
  "recordedAt": "2026-11-24T18:00:00Z",
  "request": { "task": "…", "messages": [], "outputSchema": {}, "maxOutputTokens": 64 },
  "response": {
    "output": {},
    "model": "…",
    "modelVersion": "…",
    "usage": { "inputTokens": 0, "outputTokens": 0 }
  }
}
```

When no recording matches, the adapter throws `RecordingNotFoundError`, and its message names the file it looked for. That is the file to create.

The recordings in the repository today are **synthetic samples**, written by hand and marked so. Real ones will be made on purpose, with a cloud adapter and a developer's own key, once those adapters exist (ADR-0004, point 6). A recording must never hold a key, an identifier of a person, or a location finer than the city.

## The container image

One [`Dockerfile`](../Dockerfile), one image, four commands:

| Command         | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `api` (default) | serves HTTP: the API under `/api`, the health checks, and the public web for every other path                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `worker`        | runs the durable workflows the modules enqueued — the website Freshness Check, then Preparation — until their queues are empty, then exits; on an empty queue it finds nothing and exits with 0                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `job <name>`    | runs one batch job and exits: `environment-report`; `city-build <city> [<first day>]`, which builds and publishes the version of one city; `city-from-extract <city> [<first day>]`, which makes a city from the extract of its country, refreshes its popularity and publishes its version; `route-run <name>`, which sends the Route requests of a file of `apps/api/data/route-runs` and keeps them with their answers as a named run; `route-bench <name> [--repeat <n>]`, which times those requests and a hundred made from them against `NFR-4`; `city-measure <city>`, which prints how far the Places of a city's published version stand from the streets and how many opening hours depend on sunrise or sunset — the numbers S1.2-05 records; `fixed-city`, which gathers the fixed town from the doubles of its Sources into its frame, writes its Curator's decisions, publishes its version and reads its photographs; `places-gather [<gathering file>]`, which gathers every Source of a country, matches its records to Places through change records and recomputes the tree — with no file, the fixed town's from its doubles; `grant-roles <account> [roles…]`, which grants internal roles to an account named by its identifier or its address, with an entry in the audit log; `freshness-check <map \| wikidata \| popularity \| website>`, which runs one Freshness Check — the website's enqueues its durable workflow and launches the worker; `held-run-release <held run>`, which applies a run of the base held for a Curator and released in the console; `city-refresh [<city>]`, which refreshes the horizon of every published city and publishes a new version only where something the planner reads changed; `demo-area <area> [<stage>…]`, which prepares a demo area of `apps/api/data/demo-areas`, stage by stage — the photographs of its Places today ([below](#the-shows-environment)). The decision records name the jobs to come: the export of product events, the backup |
| `migrate`       | applies pending schema migrations and exits                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |

The build compiles the shared packages and the API, exports the Expo application for the web, and copies into the final stage only the API with its production dependencies, its migrations and recordings, and the exported web. The public web's server build is mounted inside the API's process through Expo's Express adapter (ADR-0007, point 2), in `apps/api/src/platform/public-web/`.

One detail of that adapter is worth knowing. `expo-server` 58.1.0 ships an ES-module build and a CommonJS build, and Node.js can load only the CommonJS one: the files of the ES-module build import each other without extensions, which a bundler resolves and Node.js does not. The API is an ES-module project, so it loads the adapter with `createRequire`, which is the `require` of Expo's own documentation. A plain `import` of the adapter passes the type check and fails when the process starts.

The server build that Expo exports has the mirror-image trait: it is CommonJS in files named `.js`. Node.js decides how to read a `.js` file from the nearest `package.json`, and the API's says `"type": "module"`. So `pnpm --filter @promenade/mobile export:web` ends by writing a `package.json` with `"type": "commonjs"` into the export (`apps/mobile/scripts/mark-server-build.mjs`); without it the first page request fails inside the image and works from the source tree.

## The local environment

`docker compose up --build --wait` starts everything in [`compose.yaml`](../compose.yaml). Every published port is bound to `127.0.0.1` and can be moved with a variable:

| Service                       | Address                                                               | Variable                                                         |
| ----------------------------- | --------------------------------------------------------------------- | ---------------------------------------------------------------- |
| API and public web            | http://localhost:8080                                                 | `PROMENADE_API_PORT`                                             |
| Postgres                      | `localhost:5433`, user and password `promenade`, database `promenade` | `PROMENADE_POSTGRES_PORT`                                        |
| Authentication emulator       | http://localhost:9099                                                 | `PROMENADE_FIREBASE_AUTH_PORT`                                   |
| Emulator interface            | http://localhost:4000                                                 | `PROMENADE_FIREBASE_UI_PORT`                                     |
| Emulator hub and logs         | `localhost:4400`, `localhost:4500`                                    | `PROMENADE_FIREBASE_HUB_PORT`, `PROMENADE_FIREBASE_LOGGING_PORT` |
| Object storage (S3 interface) | http://localhost:8333                                                 | `PROMENADE_OBJECT_STORAGE_PORT`                                  |
| Mail catcher                  | http://localhost:8025 (interface), `localhost:1025` (SMTP)            | `PROMENADE_MAIL_UI_PORT`, `PROMENADE_MAIL_SMTP_PORT`             |

Postgres is published on 5433, not 5432, so that it does not collide with a Postgres already running on the machine.

- **Database.** The image enables PostGIS in its default database; ours, `promenade`, is created empty, as on the managed service, and gets PostGIS from the first migration.
- **Authentication emulator.** Its project identifier is `demo-promenade`; an identifier that starts with `demo-` never reaches a real project. Users live in memory and are gone when the container stops.
- **Object storage.** Two buckets. `promenade-public` can be read by anyone; `promenade-private` answers only to a signed request. The local key pair is in `docker/object-storage/s3.json`.
- **Mail.** Whatever is sent to `mail:1025` is caught and shown in the interface; nothing leaves the machine. The API's notifications are sent there (`SMTP_URL`, [above](#notifications-the-outbox-and-its-channels)), and the alerts of the base go to `administrators@promenade.test` (`PROMENADE_ALERT_EMAIL`), an address on a domain kept for tests.
- **Scheduler.** The service `cron` calls the API's tick a minute past every hour, as Cloud Scheduler will ([above](#the-hourly-tick-and-the-jobs-it-launches)); it publishes no port, and the jobs the tick launches run as child processes of the API's container, so their output is in its log.
- **Images.** Compose builds two images and names them after the project: `migrate` builds the application's, which `api`, `worker` and `job` run, and `firebase-auth` builds the emulator's. The project is `promenade` (the `name:` of `compose.yaml`), so they are `promenade-app:local` and `promenade-firebase-emulator:local`. Another copy of the environment — a worker's, a front review's, the journal suite's — started with `-p <name>` or `COMPOSE_PROJECT_NAME=<name>` builds `<name>-app:local` and `<name>-firebase-emulator:local` and leaves these alone, as it does the containers and the volumes; its ports it moves with the variables above. Compose puts the project's name into `compose.yaml` however it was given, which `docker compose -p <name> config --images` shows.

To start from nothing, remove the volumes:

```bash
docker compose down --volumes
```

### Opening the environment to a phone

A phone on the same network reaches the environment through [`compose.lan.yaml`](../compose.lan.yaml), named on top of `compose.yaml`; without it nothing listens beyond `127.0.0.1`. `PROMENADE_LAN_ADDRESS` is this machine's address on that network, and Compose refuses to start without it:

```bash
PROMENADE_LAN_ADDRESS=192.168.1.20 \
  docker compose -f compose.yaml -f compose.lan.yaml up --build --wait
```

What the network then sees, on the machine's address as well as on `127.0.0.1`:

| Service                 | Port                                   | Why a phone needs it                                                                 |
| ----------------------- | -------------------------------------- | ------------------------------------------------------------------------------------ |
| API and public web      | `PROMENADE_API_PORT` (8080)            | the application's requests, the public web and the Route Pages                       |
| Object storage          | `PROMENADE_OBJECT_STORAGE_PORT` (8333) | the map's files and signed links, which the API then makes for the machine's address |
| Authentication emulator | `PROMENADE_FIREBASE_AUTH_PORT` (9099)  | a Guest is made there by the phone; the web is built again to name that address      |

Postgres, the emulator's interface, its hub and logs, and the mail catcher stay on `127.0.0.1`. Everything is local data with local keys — the emulator's users, the object store's key pair of `docker/object-storage/s3.json` — but anyone on the network can read the API, the public bucket and the emulator while it runs: use it on a network you trust. To close it again, start the environment without the override, which binds every port to `127.0.0.1` alone:

```bash
docker compose up --build --wait
```

The application on a phone takes the API's address from `EXPO_PUBLIC_API_ORIGIN` (`http://192.168.1.20:8080`). A browser on a phone opens the public web there; copying a link needs a page the browser calls secure, which a plain address on the network is not, so the web copies it the older way.

`pnpm check:handover` (`tools/handover-check`) prepares the check of S1.2-06 on this: with `PROMENADE_LAN_ADDRESS` set, it asks the environment for a Route of twenty stops, saves it as a Guest, and puts a page into the public bucket — the links of the Route to each map application cut at every length, the links that leave the start out, and its GPX and KML files, each read back first — which a phone opens from the object store, already open to it. It follows the `PROMENADE_*` variables of `compose.yaml`; [`docs/checks/S1.2-06.md`](checks/S1.2-06.md) is the procedure and the table of results.

## The show's environment

The real city with its demo area prepared lives in a compose project of its own, `promenade-show` (S1.11-01): its own containers, volumes, images and ports, apart from the owner's `promenade`, the tests and the worktrees of other sessions, so that no branch's migration and no `down --volumes` of theirs reaches it. It is the same `compose.yaml` with [`docker/show/compose.show.yaml`](../docker/show/compose.show.yaml) on top, which names none of the fixed town's files: the hourly Freshness Checks of the map and of Wikidata read no invented country into the real base, and the monthly one of popularity composes the real city from its own Sources. Its ports and its demo area are in [`docker/show/show.env`](../docker/show/show.env):

| Service                       | Address                                                               |
| ----------------------------- | --------------------------------------------------------------------- |
| API and public web            | http://localhost:8380                                                 |
| Postgres                      | `localhost:5733`, user and password `promenade`, database `promenade` |
| Object storage (S3 interface) | http://localhost:8733                                                 |
| Authentication emulator       | http://localhost:9399, its interface http://localhost:4300            |
| Mail catcher                  | http://localhost:8325 (interface), `localhost:1325` (SMTP)            |

```bash
pnpm show:up
```

builds the image from the working tree, starts the project and migrates it, publishes the city of the demo area with `job city-from-extract <city>` — which fetches its extract, seeds, loads, composes its popularity, seeds its Key Places and publishes its version ([above](#a-city-from-the-extract-of-its-country)) — unless it is published already, and prepares the area with `job demo-area <area>`. Run again, it downloads nothing new and changes nothing: a published city is not made again (`pnpm show:up --refresh-city` makes it again from its pinned extract, which asks the Sources of popularity anew), and each stage of the preparation leaves alone what it has done. `pnpm show:prepare` runs the preparation alone. Scripts that write into an environment — the smoke test, the web walks — refuse this one, which publishes a real city; they run against a project of the fixed town.

**The demo area** is data, `apps/api/data/demo-areas/<area>.json`: an outline of a part of the city, why it is drawn there, and the Key Places it shows — about fifty, chosen by popularity — each named by its Wikidata item, with its name, kind, popularity and point as they were when it was drawn. `demo-areas.test.ts` holds every file to it: between 40 and 60 Places, each once, each inside the outline, in a city of the data. `pnpm show:candidates` lists the Key Places inside the outline, most popular first, from the base of the running show: what the file is drawn from again after a new run of popularity.

**The stages** of `job demo-area <area> [<stage> …]`, in order — every one when none is named:

| Stage       | What it does                                                                                                                                              |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `photos`    | the photograph of each Place of the area from Wikimedia Commons, with its author and licence, kept in the public bucket ([above](#photographs-of-places)) |
| `knowledge` | the Dossier of each Place and its Story in Russian and English, written by the language model of the show ([above](#dossiers-and-stories-of-places))      |

**What the first run downloads**: what `city-from-extract` downloads for the city ([above](#a-city-from-the-extract-of-its-country)), and for the photographs, one request to Wikidata, two to Commons and two thumbnails of some tens of kilobytes each per Place kept.

**The language model of the show** is a real one on a free tier: the OpenAI-compatible adapter of the `LanguageModel` port on Groq (ADR-0004, as amended on 15 December 2026), `openai/gpt-oss-20b` for `fact-extraction` and `openai/gpt-oss-120b` for `story-writing`, both with a low reasoning effort — configuration in `docker/show/compose.show.yaml` (`LANGUAGE_MODEL_ADAPTER`, `LANGUAGE_MODEL_BASE_URL`, `LANGUAGE_MODEL_KEY_VARIABLE`, `LANGUAGE_MODEL_TASKS`, a JSON object of a model and its parameters per task, `*` for any other). Its key is `GROQ_API_KEY` of `apps/api/.env`, which `scripts/show.mjs` reads — that variable alone, never printed — and hands to Compose. The free tier allows each model 30 requests and 8 000 tokens a minute and 200 000 tokens a day (read on 15 December 2026): the adapter sends one call at a time, waits as long as a 429 says up to 90 seconds, and fails the call with the wait beyond it, so that a spent daily limit ends the stage with its Dossiers kept and the next `pnpm show:prepare` goes on. Preparing the fifty Places takes about 100 calls of each model. Without the key the show runs with facts and photographs only. Every other environment and every test keeps the replay adapter; the adapter's own tests replay exchanges recorded with Groq (`src/ports/language-model/testing/exchanges/`).

**A backup** of the show — its only copy until the data moves to the cloud (`S2.0-05`):

```bash
pnpm show:backup [<folder>]
```

dumps the database (`pg_dump -Fc`) and copies every object of both buckets, with their media types, into a folder outside the repository — by default `~/promenade-show-backups/<time>/`. Put back into an empty project, it is `pg_restore` of `promenade.dump` into the database and `node /show/copy-buckets.mjs in /backup/buckets` in a `job` container with the folder mounted, as the backup mounts it ([`docker/show/copy-buckets.mjs`](../docker/show/copy-buckets.mjs)); rehearsing that restore is S1.3-12's.

## Running parts from sources

The API, against the services of the compose environment:

```bash
cp apps/api/.env.example apps/api/.env
```

```bash
pnpm dev:packages
```

```bash
pnpm dev:api
```

`dev:packages` compiles the shared packages and the API into `dist` and keeps doing so on every change; `dev:api` runs `dist` and restarts on change. Stop the `api` container first, or give the process another `PORT`.

The console, at http://localhost:5173, proxying `/api` and `/health` to the API:

```bash
pnpm dev:console
```

It signs people in with Google through Firebase Authentication, and with the variables of `apps/console/.env.example` set it does so at the Authentication emulator of the environment, whose window asks for an account in place of Google's. `PROMENADE_API_ORIGIN` names the API it proxies to (`http://localhost:8080`) and `PROMENADE_CONSOLE_PORT` its own port. A person signed in sees nothing of the base until `docker compose run --rm job grant-roles <their address> curator` grants them a role; the console asks the API which roles the database gives them, and the API checks the role again on every request.

The public web with Expo's development server (it reads the shared packages from `dist`, so `pnpm dev:packages` must be running or `pnpm build` must have run):

```bash
pnpm dev:mobile
```

## The application on a phone

The application runs on a phone as a **development build**: the native shell with `expo-dev-client`, which loads the JavaScript from the development server (`pnpm dev:mobile`). Expo Go is not enough — the application carries native modules of its own choosing. The native projects `apps/mobile/android` and `apps/mobile/ios` are generated from [`app.json`](../apps/mobile/app.json) by `expo prebuild`; they are ignored by git and never edited by hand.

**The Expo SDK is pinned exactly** (`"expo": "58.0.26"` in `apps/mobile/package.json`, no range), because the location interface the Outing relies on is still Beta (ADR-0005, point 4). The packages of the SDK follow it: add or upgrade one with `pnpm --filter @promenade/mobile exec expo install <package>`, which picks the version that belongs to the pinned SDK. Moving to another SDK is a change of its own, with the device check repeated.

### Android, on Linux

Needs JDK 17 and the Android SDK, with `ANDROID_HOME` pointing at it; Gradle downloads the rest. One command generates the native project and builds the debug variant, which is the development build:

```bash
pnpm --filter @promenade/mobile build:android:dev
```

The result is `apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk`. Install it on a phone connected with USB debugging switched on, then start the development server:

```bash
adb install -r apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk
```

The release variant, signed with the debug key, is the **check build**: it carries its JavaScript, runs it in production mode and starts with no development server — what a walk away from the desk needs, and the only build whose timing of the planner says anything of `NFR-4`. It needs the shared packages built, since Metro reads them from `dist`:

```bash
pnpm build && pnpm --filter @promenade/mobile build:android:check
```

The result is `apps/mobile/android/app/build/outputs/apk/release/app-release.apk`. Like the debug variant it reads plain HTTP (`apps/mobile/plugins/with-local-network.cjs`), because the local environment it talks to over the network speaks no HTTPS. A cold build of either variant takes about twenty-five minutes on the owner's machine; `-PreactNativeArchitectures=x86_64` (or `arm64-v8a` for a phone) after the Gradle command builds one architecture of the four.

Both run in the pipeline, in the workflow **Android development build** ([`.github/workflows/android-dev-build.yml`](../.github/workflows/android-dev-build.yml)): on a pull request that changes the native configuration of the application — `app.json`, its `package.json`, the lockfile and the workspace's list of install scripts, the config plugins of `apps/mobile/plugins`, the map's files and their config plugin — and by hand from the Actions page. It generates the native project once and builds both variants in it — `expo prebuild` of SDK 58 recreates `android` unless told `--no-clean`, which would delete the first package — for the two architectures of phones and emulators, and keeps each package for fourteen days, as the artifacts `promenade-android-development-build` and `promenade-android-check-build`, so a phone can be given a build without a toolchain on the desk. The pipeline uses JDK 17, as this guide asks; the owner's machine has built with JDK 21.

### iOS, on the owner's Mac

Needs Xcode and CocoaPods, and the iPhone connected and trusted. In a clone of the repository on the Mac, after `pnpm install` and `pnpm build`:

```bash
pnpm --filter @promenade/mobile build:ios:dev
```

It generates the Xcode project, signs the build with the Apple account chosen in Xcode — a free personal team is enough for one's own iPhone (ADR-0005, consequences) —, installs it and starts the development server. The first time, Xcode asks for the team: open `apps/mobile/ios/Promenade.xcworkspace`, choose it under _Signing & Capabilities_, and run the command again. A build signed by a free team stops opening after seven days and is installed again the same way.

The check build of the iPhone is the Release configuration, built and installed the same way, with its JavaScript inside:

```bash
pnpm --filter @promenade/mobile build:ios:check
```

### The engine of an Outing and the device check

`apps/mobile/src/outing` is the engine of an Outing (S1.3-10), built for the device check of S1.3-11 (ADR-0005, point 6) and behind interfaces a native module can replace if the check fails (point 7):

- **The location session** (`location/`): `LocationSession` — start, stop, the stream of fixes. `createDeviceLocationSession` asks for the foreground permission at the Start and for nothing else, never "always"; on Android it runs the position watcher of `expo-location/next` with its location foreground service, on iOS live updates with a background activity session, which `expo-location` delivers to a task of `expo-task-manager`. The task is defined in the global scope of `expo-location-api.ts`, which the root layout reads at the start of the application, on both systems; only iOS starts it, since on Android the delivery to a task needs the "always" permission. Should the task not be defined, the session reads positions only in front and the log says why. `createSimulatedLocationSession` plays a recorded track instead, for tests and emulators. `device-location-session.test.ts` holds that nothing asks for the location before the Start, and that no source and no configuration asks for "always". When the application is killed during an Outing, Android brings the location foreground service back by itself at the next start and iOS keeps live updates registered: the root layout stops whatever such a session left (`leftover-session.ts`), since no Outing is under way until its Start.
- **The playback engine** (`audio/`): `PlaybackEngine` — load, play, pause, seek, speed, the line of what waits, and events. `playback-machine.ts` is its state machine as a pure function, tested for calls, headphones, the audio of other applications and speed; `playlist-engine.ts` carries it to a playlist of `expo-audio`, whose lock screen and headset give play, pause, back ten seconds and the next Story. Whether other audio is lowered or paused while a Story plays is a setting (`audio-mode.ts`, `DEFAULT_OTHER_AUDIO`), not code. Every change of the audio from outside — lowered, restored, paused, resumed — is an event; `expo-audio` cannot tell a pause by another application from one by the person on the lock screen, nor a pause from the audio taken for good, and the log says which it saw.
- **The engine** (`engine/outing-engine.ts`): fixes go to the trigger rules, their decisions to the player — a Story started, cued or offered — and the player's reports back to the rules. No timer drives it, so it runs on behind a locked screen as long as fixes come.

**The check build** opens its page by address, as `/map-check` is opened: `promenade://outing-check`, which may carry the address of a map's archive (`?map=…`) so that it need not be typed on the phone. The page lays the test Outing — the number of Places and the circle are settings, and the circle is laid round where the person starts, or round a point chosen on the map: no city is in the code —, plays synthetic Narrations made on the phone (beeps that count the Place, then a tune: no voice, no model, nothing to pay), and writes **the log** of the check into a database file of its own, `outing-check.db`: the gaps between fixes and a line a minute, every trigger event and automatic start with whether the application was in the background, the player's events and every change of the audio from outside, the session's notices, the charge of the battery (`expo-battery`) at the first fix and every five minutes of fixes after, and the timings of the planner — never a position. The log stays on the phone until it is exported by hand (_Export the log_, a file of one JSON object a line, handed to the share sheet). It also goes to the console, which `adb logcat` shows.

`/planner-timing` plans a fixed problem of 150 candidates five times on the phone's engine and shows the first, the median and the slowest run, whether that is within the two seconds of `NFR-4`, and whether the build is the production one. The problem is drawn by `tools/planner-suites` (`timing-fixture.ts`) and kept in `apps/mobile/src/outing/check/timing/fixture-problem.json`; a test of `tools/engine-parity` holds the file to the generator, and `pnpm --filter @promenade/engine-parity timing-fixture` writes it again.

**In an emulator**, which has no fused location, the recorded walk inside the application runs on the timers of JavaScript, which stand still while the screen is locked. To judge the locked screen, `apps/mobile/scripts/outing-check/play-track.mjs` plays the walk of the test Outing into the emulator's own location with `adb emu geo fix`, and the check build reads it through the session of the platform (`pnpm build` first; the point is an argument, the middle of the map's test area for example):

```bash
node apps/mobile/scripts/outing-check/play-track.mjs \
  --anchor "$(node -p "const b=require('./apps/mobile/scripts/map-test-area/fixture/test-area.json').bounds; [(b[1]+b[3])/2,(b[0]+b[2])/2].join(',')")" \
  --places 3 --radius 100 --walk-speed 5
```

### The data on the device

Outing state and the offline journal live in SQLite on the device (ADR-0005, point 5); `apps/mobile/src/storage/` holds the beginning of it.

- **Migrations are forward only.** [`migrations.ts`](../apps/mobile/src/storage/migrations.ts) is an ordered list; the version of a database is `PRAGMA user_version`. A step that has shipped is never edited, reordered or removed — phones have applied it; a mistake is corrected by the next step. Each step runs in one transaction with the change of the version. An application older than the data it finds refuses to open it.
- **To add a step**, append `{ version: <next>, name, sql }` to the list. The test `migrate.test.ts` applies the whole list twice to a real SQLite file and compares the schema.
- **Screens read through the layer**, not through `expo-sqlite`: `useDeviceDatabase()` gives the state of the database (`opening`, `ready`, `failed`, `absent`), and the functions beside it (`device-settings.ts` is the first) take the `SqlDatabase` it holds. That interface is the part of `expo-sqlite` we use, which is why the tests can run the same SQL on the SQLite built into Node.js.
- **The browser has no device database** (`absent`): an Outing runs in the application only (ADR-0007, point 1). `DeviceDatabaseProvider.web.tsx` keeps `expo-sqlite` out of the web bundle.

### The Guest on the device

A Guest is an anonymous Firebase user (ADR-0019, point 1), and `apps/mobile/src/identity` is the only place the application names the Firebase SDK. It exports two functions. `ensureGuest()` is called right before every action the server must remember — a saved Route, a Correction, an answer to an Invitation: it signs in anonymously when the device holds no user yet and returns a token that is good to send. `currentToken()` gives the token of the user the device already holds, or `null`; it never creates a user and never throws, and `api/client.ts` puts its answer into the `Authorization` header of every request. Nothing else may sign anyone in.

Importing the module loads nothing. The SDK is loaded by a dynamic import inside those two functions, and `currentToken()` does not even load it on a device that holds nobody, so opening the application or a page — in a browser or on the server that renders it — creates no user and makes no request (ADR-0028, point 5). `page-open.test.tsx` proves it.

On a phone the Guest is kept in the device database: Firebase is given a persistence over the setting `identity.firebase` of `device_setting`, and the presence of that row is how the phone knows it holds a person. `<GuestInDeviceDatabase />`, mounted once inside `DeviceDatabaseProvider`, hands the database to the identity. When the database did not open, the Guest lives in memory until the application is closed. The browser has no device database: Firebase keeps its user in the browser's own stores, and the mark `promenade.guest` in the local storage tells a page that a Guest exists without loading Firebase.

Which project and where its Authentication answers are configuration of the build: `EXPO_PUBLIC_FIREBASE_PROJECT_ID`, `EXPO_PUBLIC_FIREBASE_API_KEY` and, for the emulator only, `EXPO_PUBLIC_FIREBASE_AUTH_EMULATOR_URL` ([`apps/mobile/.env.example`](../apps/mobile/.env.example)). Metro compiles the values into the bundle, so the image build takes them as build arguments, which `compose.yaml` sets for the emulator. A build that names no project has no Guests and still does everything that needs none. On a phone the emulator's address is the machine's address on the network, not `127.0.0.1`.

The tests use doubles of the Firebase calls and need nothing running. `guest.emulator.test.ts` runs Firebase's own build for React Native over a real SQLite file against the Authentication emulator of the compose environment, and removes the users it makes; the pipeline runs it after the integration tests:

```bash
PROMENADE_CLIENT_EMULATOR_TESTS=1 pnpm exec vitest run --project mobile apps/mobile/src/identity
```

### The Profile on the device

A Profile belongs to the device (`apps/mobile/src/profile`). On a phone it is the one row of the table `profile` of the device database (step 2 of `migrations.ts`): how the set-up ended, the Interests and the Dealbreakers as JSON text, the pace, the language of Stories, and when it was written. A theme, a Dealbreaker, a pace and the code of a language are open strings there (`I18N-3`); what the lists of `contracts` no longer have is dropped when the row is read (`kept-profile.ts`), so a change of a list is never a migration of the device. A browser has no device database and keeps the same Profile in its local storage under `promenade.profile`. No row means the set-up of the first launch is still to come.

`ProfileProvider`, mounted once inside `DeviceDatabaseProvider`, reads the Profile and holds it for every screen; `useProfile()` gives `state`, `profile`, `setUp` and `save`. Until the device has been read, and on the server that renders a page, the state is `loading` and the Profile is the neutral one. A device that cannot read its place has the neutral Profile of a skipped set-up, so that nobody is asked twice. A saved Profile holds at once; when the write fails `save` rejects and the Profile holds until the application is closed. `FirstLaunch` stands around the first section and leads a person who has neither finished nor skipped the set-up to `/setup`; no other page is taken away from the person who opened it.

Nothing of a Profile leaves the device except through `memberOfProfile(profile, memberId)`, which makes it a member of a Route request. Saving is no action the server remembers and makes no Guest. The language of the interface is a setting of the device and not part of the Profile; the language of Stories is (`storyLanguage`, `null` to follow the interface), and `narrationLanguage()` chooses the language of each Narration from it, the interface and the languages the Story exists in. The set-up and the Profile are checked against WCAG 2.2 level AA in a real browser by `profile/screens.browser.test.tsx`.

### The map

**One component.** `apps/mobile/src/map` exports `MapView` (ADR-0008, point 7); a screen gives it the address of the city's archive with its attribution, the language, what to show, the Routes, the start, the finish and the person's position, and hears a picked point or a pressed stop (`map-view.types.ts`). `MapView.tsx` is the phone (MapLibre Native), `MapView.web.tsx` the web (MapLibre GL JS). Both draw the same style and stand the same marks of the design system on it. The archive is read from the public bucket by range requests as `pmtiles://<address>`, with no tile server, and the attribution that comes with the source is drawn by the component itself and stays in sight.

**The style is the design's.** `approved-styles.ts` reads the three styles of `design/system/map`; `map-style.ts` sets where the tiles and the glyphs are and which language the names are in (`name:<language>`, then the local `name`; `I18N-2`), and adds the Route as the data of the `route` source. The one layer the application adds is the faint line of another option.

**On the server and in the browser.** MapLibre GL JS is named in `web-engine.ts` only and loaded by `import()` once the frame is on the page: the server renders the ground, the name and the attribution, and a page without a map never downloads the renderer. The frame carries `data-map-drawn`, which an end-to-end test waits for. The in-app browser pane of a session has no WebGL 2: a live map is judged in a real Chrome.

**The files that ship.** Only tiles come over the network. The glyph ranges are in `apps/mobile/assets/map/glyphs`. `src/map/shipping/copy-web-files.mjs` copies them, with the worker of MapLibre GL JS from its package, into `public/map-files` before the development server and the web export; the map asks for `/map-files/…`, and the smoke test asks the image for each file. The config plugin `src/map/shipping/with-map-files.cjs` copies the glyphs into the native projects at `expo prebuild`; the map asks for `asset://map-files/…`. After a change of a glyph the native shell is built again. `public/map-files` is generated and ignored.

**The test area.** `apps/mobile/scripts/map-test-area/cut.mjs --bbox <w,s,e,n> --source <build> [--put]` cuts a few streets of a published Protomaps build into `fixture/test-area.pmtiles`, with a record beside it; the area is a parameter and no place is named in code. `map.browser.test.tsx` draws the fixture in Chrome in three themes and two languages; with `VITE_MAP_TEST_ARCHIVE` it reads it from the local object store. The page `/map-check` shows the same area on a phone, from `EXPO_PUBLIC_MAP_TEST_ARCHIVE` — the page of the recorded check on Android, whose steps are in [`docs/checks/S1.1-09-android.md`](checks/S1.1-09-android.md).

**Runs of Route requests.** `job route-run <name>` sends the requests of `apps/api/data/route-runs/<name>.json` — its `cityId`, an optional `about`, and `requests`, each with a `label`, a `leavesAt` and a `request` — through the planning module, one after another and against no limit. It keeps them in the base as one run, each request with its answer and its timings (prepare, plan, total), and prints one line per request and the address of the page. `/routes-check?run=<id>&compare=<id>&request=<n>` draws a run on the map of its city: the Routes offered, and the stops of the one looked at with their times and reasons; another run of the same name goes beside it, so that a change of configuration is seen on the same requests. Each option is measured when a run is read, from what was stored — the share of the time asked for it uses, its stops an hour, the shares of its stops visited inside and held by another option too —, so a run stored before the measures existed has them; the job prints them under each request, and the page shows them per request and as the means of the run. The endpoints `/api/service/route-runs[/:runId]` answer only where `LOCAL_SERVICE_ENDPOINTS` is on, as it is in compose.

**The benchmark of `NFR-4`.** One command, in the local environment with the city published:

```sh
docker compose run --rm job route-bench minsk
```

It sends the requests of `apps/api/data/route-runs/minsk.json`, then a hundred requests made from them with a fixed seed — near the same starts, within six hours of the same instants, with drawn lengths, Parties, Profiles and settings, so that the city stays in the data — one after another through the planning module, and times each from the call to its answer. It prints a line per request, then the 50th and 95th percentiles, the slowest and the first request, and the refusals by code; it fails when the 95th percentile is over 3 s, when the first request took over 6 s, and when any search outlasted the limit (`planning.timed-out`). Measured on 4 December 2026 in a local environment on the developer's machine: p50 1 150 ms, p95 2 463 ms, the slowest 3 500 ms, over 1 120 answers of `--repeat 10`. `--repeat 10` sends every request ten times, all of them once before any again, and fails when a request is answered two ways (`NFR-2`): a run of about half an hour. Each request is stored as a request of a run is, and no run is kept.

### Requesting a Route

`apps/mobile/src/routes/request` is the request screen and the Routes offered: one screen in steps — the form, the Routes being built, the options, one option opened, or a state in which there is nothing to offer. `RequestScreen` holds the state and does the asking; everything it decides with is a pure function beside it: `request-form.ts` (the form, the request it becomes, a relaxation applied), `flow.ts` (the step an answer leads to), `offered.ts` (the options as rows and as Routes of the map). It takes the planning API (`api/planning.ts`, over `askEndpoint` of `api/endpoint.ts`), the position of the device (`position.ts`) and the member of the Party as props, so a test hands in doubles and the first section hands in the Profile.

**A position never leaves the device finer than a cell** (invariant 8 of §3.6). `buildRouteRequest` is the one place a position becomes part of a request, and only through `coarsenToCell` (`cell.ts`): a fixed global grid of 125 m, whose centre and size are all that is sent. A point picked on the map is Route data and is sent as picked. `cell.test.ts` and `request-form.test.ts` hold this over generated positions, the poles and the antimeridian included. The position itself goes to the map as the dot and nowhere else, and nobody is asked for the permission before they press for it.

**Time is the city's.** `city-clock.ts` reads and writes instants by the clock of the city's time zone (ADR-0029, point 5). The form shows "now" and steps a date and a time by that clock, and sends whole seconds since the epoch.

**Nothing fits.** An infeasible answer is the message of its `reason` and its relaxations as actions; `relaxed()` applies exactly the one change and the request is sent again. A Dealbreaker is lifted in the form (`liftedDealbreakers`), never in the Profile. A test walks the closed lists of `contracts`, so a new code without a text fails. Over the limit of requests the screen says in how many minutes to try again.

**The bar of the sections** (`app/(tabs)/_layout.tsx`) is the design system's, with its room under the screen. A screen that steps into something of its own calls `setShellBarAside` (`shell-bar.ts`), and the bar leaves until it steps back.

**End to end.** `pnpm test:e2e:web`, after `pnpm build` and `pnpm --filter @promenade/mobile export:web`, serves the export of the working tree on a free port, hands `/api` on to the running API and walks the screen in Chrome, each walk from a browser that has never been here: the set-up skipped or gone through, with the member of the request checked against it; a point picked on the map; a position sent as its cell; a request nothing fits and the tap that relaxes it; the bar of the sections as the server wrote it; an option opened and saved, whose first save makes the Guest and one person record, and which the browser still holds whole with the network off; a Route planned from the position, shared from the Route screen and opened by its link in a browser with no cookie, whose Route Page lists its stops in order, hands over the same links and files as the Route screen with no point the position gave, and takes a copy into the visitor's collection on the server — that walk also reads the page as the API's own server writes it, its link-preview tags and its picture, so the API must run an image built from the working tree. The walks that save ask the environment's Postgres and Authentication emulator too (`PROMENADE_POSTGRES_PORT`, `PROMENADE_FIREBASE_AUTH_PORT`), so the export they walk must be compiled for that emulator, with the variables `EXPO_PUBLIC_FIREBASE_*` of `apps/mobile/.env.example` set when it is exported, as the pipeline does. Every step is held to WCAG 2.2 level AA, the map included, and a step with a map is looked at only once its streets are drawn. The walks that expect two or three options state the time through the form — ten in the morning of the next day by the city's clock — so that the hour of the run does not decide them; one walk stays on "now" and accepts what the planner rightly answers at that hour. What a town offers — which Routes, where their stops stand on the map — depends on the hour and on the day of the week, and a check that reads the clock of the machine passes by day and fails in the evening, so the pipeline reads no clock: it tells the walks it is noon (`--clock 12:00`) and then walks the day and the week (`--sweep`): the walk of "now" at an hour every three hours on each of the next seven days, begun an hour later on each day so that every hour is visited, and the walks of the next morning once on each of the seven days. `--clock HH:MM` tells the walks another hour and `--day N` the day N days from today (up to 13: the town holds its hours for a fortnight); `--sweep-step 1` sweeps every hour of every day; `--shots <folder>` keeps a picture of every step, `--only <walk>` runs one. A failed walk of a sweep names the day and the hour it was told, and `--clock` with `--day` repeats it. The days a sweep visits are the days from the build of the town, so a public holiday of the seed's calendar is walked only by the runs whose fortnight holds one. A run sends twelve Route requests and a sweep about 175, which count towards the limit of the caller's address; the local environment allows 600 an hour, so a sweep fits three times in an hour at most. The pipeline runs the walks after the integration tests. The walks write — Guests, saved Routes, Route requests — so they do not start against an API that publishes any city but the fixed town of the fixtures, and say so (`scripts/fixed-town.mjs`); the smoke test, which makes a Guest and stores a Route request, refuses the same way. Both take the API from `PROMENADE_API`; the smoke test falls back to `PROMENADE_API_PORT`.

### Languages

The interface texts are in `packages/i18n`: one catalogue, with keys by area, plural rules written in CLDR notation and read by the package itself, and dates and times formatted for the language in a time zone the caller names. A language is a `Language` value added to the catalogue — its texts, its plural rule, its formats — so a third language is texts alone, which a test proves with an invented one (`@promenade/i18n/testing`). A test fails when a key, a placeholder or a plural form is missing in a language, or when an error code of `contracts` has no message in one.

A text whose value puts a quotation inside another nests it as the language writes it: `К месту «{name}»` with `Пекарня «Корица»` gives `К месту «Пекарня „Корица“»`, and English nests `‘…’` inside `“…”` (`nestQuotes` of `message.ts`, applied to every text the catalogue fills — the application, the public web and the console alike). A screen takes its texts through `useTranslator()` and never names a language; `error(code)` gives the message of an error code, and an unknown code gets the general one. Which language is shown is decided by `InterfaceLanguage` (`apps/mobile/src/i18n`, `apps/console/src/i18n`): the person's choice when there is one, otherwise the languages of the device or the browser, otherwise Russian. `useInterfaceLanguage()` lists the languages and switches without a restart. The choice is kept in the device database on a phone (the setting `interface.language`), in the cookie `promenade_language` on the web — the server reads it, or `Accept-Language`, to render the page in that language and to state it in `<html lang>` (`apps/mobile/src/app/+html.tsx`), and answers with `Vary: Accept-Language, Cookie` — and in the browser's storage in the console, which is another origin and has a switch of its own.

`promenade/no-literal-text` keeps written-out text off the screens of the three clients. The list of languages the interface has is content of that package. Everywhere else — in the schemas of `packages/contracts` (`localeCodeSchema`, `localizedTextSchema`), in the device database — the code of a language is an open string, so that adding a language changes no data structure (`I18N-3`).

## The design system in code

The approved design is `design/system/` (open it with `pnpm design`). Its tokens and components exist as code in the two client applications; `design/system/tokens.json` stays the one place a colour, a size of text or a distance is written.

```
design/system/tokens.json, icons.js, specimens.js, design/data/*.json
        │  pnpm design:build   (design/tools/build-code.mjs)
        ▼
apps/mobile/src/ui/tokens.generated.ts      colour in three themes, type, space, radii, sizes, elevation, motion
apps/mobile/src/ui/icons.generated.ts       the icons as drawings
apps/mobile/src/ui/specimens/*.generated.json   the list of components to show, and the sample content
apps/console/src/ui/tokens.generated.css    the same tokens as CSS custom properties
apps/console/src/ui/icons.generated.ts, specimens/*.generated.json
```

**Changing a token changes every screen.** Edit `tokens.json`, run `pnpm design:build`, commit both. `pnpm lint:design` fails while a generated file is out of date. Generated files are never edited and are left alone by Prettier.

There is no shared package for the tokens: one source with generated copies needs none.

### In the application and on the public web (`apps/mobile/src/ui`)

- `theme/` — `ThemeProvider` and `useTheme()`. The theme gives `color`, `space`, `radius`, `size`, `lift`, `motion` and `text(role)`, already chosen for the scheme (light, dark, or the sun theme the person switches on) and the system (iOS, Android, web). A pane of glass is solid on Android, in the sun theme, in the saver mode and with "reduce transparency"; nothing moves with "reduce motion".
- `base/` — what everything is made of: `Txt` (a role of the type scale), `Icon`, `Pane` (Liquid Glass or its solid surface; on iOS the system's own material through `expo-glass-effect`), `Touch` (target size, press, focus ring), `Spinner`.
- `controls/`, `states/`, `sheets/`, `layout/`, `platform/`, `lists/`, `route/`, `map/`, `player/`, `web/`, `party/` — the components, named as in `design/system/parts/`.
- `specimens/` and `page/` — the components page.

A screen is built from these components and takes anything else it needs from `useTheme()`; what it must do beyond them — signs, a glance, its states, its words — is in [the rules of a screen](ui-rules.md). A component holds no words: every label is a prop, and the screen passes a text of `packages/i18n`.

### In the console (`apps/console/src/ui`)

The console's variant is React with style sheets: the same tokens as custom properties, its own density (`--cs-*`), no glass. `styles/console.css` is written from the tokens alone; the components are in `ui/` beside it. It is drawn for a desk; below 1 024 pixels — a narrow window, or the text at 200 % — the navigation becomes a band over the page, the page scrolls as a whole and a map stands over its pane.

### The console of Places (S1.3-05)

`apps/console/src` holds the session (`session/`: Firebase's own client, then `GET /api/console/me`, which answers the roles from the database), a router of its own on the History API (`routing/`), the client that sends every request with the client's version and the person's token and checks every answer against its schema in `contracts` (`api/`), the frame with the choice of the city (`frame/`), the map (`map/`) and the screens (`screens/`). The map is MapLibre GL JS over the PMTiles archive of the city's published version, in the styles of `design/system/map`, with the glyphs of `design/assets/glyphs` served under `/map-files/glyphs/`; a boundary is drawn and edited with `terra-draw`, a multipolygon as several polygons joined when it is saved, and a boundary that crosses itself is refused while it is drawn. The API side is the module `console` (`apps/api/src/modules/console`): one handler per endpoint of `packages/contracts/src/console.ts`, each action run in one unit of work with its entry of the audit log, over `CURATOR_API` of the places module, which edits, hides, selects, merges, splits, moves and undoes through change records (`internal/curator`) and reads the list, the Place, its history and the preview of its hours.

**Key Places** are an attribute of a Place (`keyPlace`: how it came on the list — page views, heritage or a Curator —, or nothing) seeded by the rule `key-places` from the popularity of the Source of page views and from the heritage categories of Wikidata, after the popularity of a city is composed: by `job fixed-city` and `job city-from-extract`. The rule never overrides a Curator's decision; the shares are `defaultKeyPlaceSeed`, a setting. A Curator adds a Place to the list from its own page, by the switch of its row, or by searching for it from the panel of Key Places (S1.3-08): the search asks the list of Places with `q`, and adding writes the same edit, one change record with its entry of the audit log.

**What the list shows, as the owner decided after S1.3-05** (S1.3-08). The hours of a row are said in the language of the reader, not in the syntax of the map: `screens/places/hours-words.ts` reads the rules of days and times, `off`, `24/7` and public holidays, names the days as the language does (`Intl`) and writes the times by its clock — `пн–пт 10:00–21:00`, `Mon–Fri 10:00 AM–9:00 PM`; hours written beyond that — months, sunrise, comments — are said to be unreadable, and the page of the Place shows them whole. Beside the panel of Key Places the list leaves out the area and the flag, as `console-places--keys` draws it. On the map of the list a dot shows the name of its Place when the pointer is over it; when the keyboard reaches the map, the dot nearest its middle is ringed, its name shown and said, the arrows move the map and Enter opens the Place (`map/engine.ts`, `ConsoleMap.tsx`). Below 1 024 pixels the map of the list is as high as the map of a Place.

**Tests.** `apps/api/integration/console.test.ts` runs the whole API over the fixed town gathered as `job fixed-city` gathers it, with the Curator, a Moderator and a Guest of the in-memory provider: every refusal, the list, tracing, every edit, the preview of hours, merge and split back, undo, the seed of Key Places and a Curator's addition, the append-only log, one entry per action, and a walk of every console route that finds none without its entry. `apps/console/src/screens/console-screens.browser.test.tsx` holds every state of the screens to WCAG 2.2 level AA in both languages and both themes. **End to end**, `pnpm test:e2e:console` builds the console of the working tree for the Authentication emulator, serves it and walks it in Chrome against the API of the environment (`PROMENADE_API`): a person signs in with Google at the emulator and is refused, `job grant-roles` makes them a Curator (through `CONSOLE_WALK_COMPOSE`, `docker compose` by default), and the Curator finds a Place by a part of its name, traces every value to its Source with its licence and date, edits its hours and sees the fortnight change before saving, undoes the edit, merges a Place near it and splits it back; the history shows each step and the audit log, read from Postgres (`PROMENADE_POSTGRES_PORT`), holds one entry for each. It writes, so it refuses an API that publishes any city but the fixed town; `--shots <folder>` keeps a picture of every step.

### The queues of the console (S1.3-08)

Two sections join Places in the console's navigation, each reading the endpoints of `packages/contracts/src/console-changes.ts` and `console-sources.ts` (`apps/console/src/screens/proposed-changes`, `screens/sources`):

- **Changes** (`/changes`, `/changes/<record>`, `/changes/held/<run>`; `console-changes` of D-04) — the figures of the base's changes; origin chips, area, kind of Place and order kept in the address; the held runs first, then the open Proposed Changes grouped by run and by sort with a Place's together, a low-risk group accepted at once with the records the Curator saw, then what was applied without a person in thirty days. The chosen change stands beside the list with its evidence, the rule it came by, why it waits and the other origins that propose something else, and the history of its Place beside it; a decided change says whether it can be undone, and when it cannot, the main action goes to the Place's page to correct it. A held run shows the limits it passed, what it would have done by sort and the runs of its Sources, and is released or discarded after a question. The navigation counts what waits (`frame/queue-count.tsx`): read once per city, and again whenever the page of changes answers.
- **Sources** (`/sources`, `/sources/freshness`, `/sources/websites`; `console-sources`) — three tabs counting what waits in each: the Sources with their ledger and a start by hand, the Places counted by country, region and city with the names of each in the reader's language, and the doubtful matches with the chosen pair's two records on the map of the city; the Freshness Checks with their switch, interval and start, and the runs of the chosen one (the freshness by kind of Place the drawing shows beside them is S1.4-09's); the fragments of websites beside the hours of the base, with "enter hours" and "dismiss", and the Places to check in person, with a confirmation and a way to correct on the Place's page.

Each state of both is held to WCAG 2.2 level AA in both languages and both themes, and every answer of the Curator is sent to its endpoint, in `changes.browser.test.tsx` and `sources.browser.test.tsx`; the answers they are tested on parse with their endpoints' schemas (`queue-answers.test.ts`).

### The components pages

Every component in every state, in Russian and English, in light and dark, with the titles and notes of the design system's own page — to be set beside `design/system/`:

| Page                               | How to open it                                                                                                                                         |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| The application and the public web | `pnpm dev:mobile`, then <http://localhost:8081/components>; switches for the language, the system (iOS, Android, web), the text size and the sun theme |
| The console                        | `pnpm dev:console`, then <http://localhost:5173/#components>                                                                                           |

`list.generated.json` is the list of what each page must show. A test fails when a component of `design/system` has no counterpart in code, or the other way round.

### The accessibility check

`pnpm test` opens both components pages in a real browser — Vitest's browser mode, driving the Chrome of the machine, headless — and runs axe-core against WCAG 2.2 level AA (`NFR-27`; ADR-0007, point 6): in both languages, in light and dark, and for the application also per system, in the sun theme and with text at 200 %. A real browser is needed because contrast and target sizes are properties of what is drawn. It needs Chrome on the machine (`CHROME_CHANNEL` names another channel Playwright knows); nothing is downloaded.

It does not replace the check by hand with a screen reader, which each stage still owes.
