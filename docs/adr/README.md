# Architecture Decision Records

These records resolve the 22 decision forks of [PRODUCT-SPEC §10.2](../PRODUCT-SPEC.md#102-decision-forks) and six cross-cutting questions that an independent review added. Each was put to the product owner with its options, their costs against the requirements, and a recommendation; the owner confirmed every one on 22–23 November 2026. One more record (0030) and a set of amendments followed the first measurements of Minsk; the owner confirmed them on 24 November 2026. On the same day the owner narrowed the product to Belarus and asked for a base of Places that is kept current; record 0031 answers that. On 30 November 2026 the owner moved the focus of the first stage to building the Route and handed directions to the map applications people already use; record 0032 and amendments to five records answer that ([what changed](#changes-after-the-focus-moved-to-building-the-route)). On 1 December 2026 the owner put the emphasis on local development and on models that are easy to change and to try; three records were amended ([what changed](#changes-after-the-emphasis-moved-to-local-development)). On 3 December 2026 the owner made the popularity of a Place a composite of swappable Sources and accepted a seventh shared package; four records and one rule of the specification were amended ([what changed](#changes-of-3-december-2026)). On 6 December 2026 the owner decided where Route edits are computed, and record 0009 was amended ([what changed](#changes-of-6-december-2026)). On 13 December 2026 the owner moved the boundaries of stages S1 and S2, and record 0020 was amended ([what changed](#changes-of-13-december-2026)).

- One file per decision: context, options considered, decision, consequences, the requirements it serves, and what was not verified.
- Requirement identifiers (`RTE-4`, `NFR-33`…) are those of the [product specification](../PRODUCT-SPEC.md); capitalised terms are those of the [glossary](../../GLOSSARY.md).
- The picture of the whole is in [architecture-overview.md](../architecture-overview.md).
- Facts quoted from providers' pages were read on 22–24 November 2026. Prices, quotas and terms change; a fact is re-read before it drives a purchase or a launch.

## Records

| # | Decision | Fork | Status |
|---|---|---|---|
| [0001](0001-cloud-google-cloud-and-firebase.md) | Google Cloud with Firebase; portable core, managed edge | 16 | Accepted, amended |
| [0002](0002-terraform-github-actions-and-local-environment.md) | Terraform, GitHub Actions, one-command local environment | 16 | Accepted, amended |
| [0003](0003-backend-shape-modular-monolith-with-workers.md) | A modular monolith with a worker, in one language | 17 | Accepted, amended |
| [0004](0004-language-models-cloud-hosted-behind-a-port.md) | Cloud-hosted language models behind one port; the model chosen by comparison | 9 | Accepted, revised |
| [0005](0005-mobile-client-expo-and-a-typescript-monorepo.md) | React Native with Expo in a TypeScript monorepo | 1 | Accepted, amended; conditional on the device check |
| [0006](0006-planner-one-deterministic-heuristic-and-an-independent-verifier.md) | One deterministic planner everywhere; an independent verifier | 3 | Accepted, amended |
| [0007](0007-web-from-the-expo-codebase-and-a-separate-console.md) | Public web from the Expo codebase; console separate | 2 | Accepted, amended |
| [0008](0008-maps-openstreetmap-pmtiles-and-maplibre.md) | OpenStreetMap tiles as PMTiles, rendered by MapLibre | 5 | Accepted, amended |
| [0009](0009-travel-times-own-pedestrian-graph-valhalla-in-s4.md) | Our own pedestrian graph; Valhalla in S4 | 4 | Accepted, amended |
| [0010](0010-storage-postgres-on-neon-and-objects-in-r2.md) | Postgres with PostGIS on Neon; files in Cloudflare R2; immutable city versions | 13 | Accepted, amended |
| [0011](0011-sources-openstreetmap-wikidata-wikipedia-commons.md) | OpenStreetMap, Wikidata, Wikipedia, Commons | 12 | Accepted, amended |
| [0012](0012-preparation-pipeline-durable-workflows-on-postgres.md) | Preparation as durable workflows on Postgres, run as a job | 8 | Accepted, amended |
| [0013](0013-statement-verification-entailment-model-then-judge.md) | Statement check: entailment model, then a judge | 10 | Accepted, amended |
| [0014](0014-speech-synthesis-and-recognition-behind-ports-aac.md) | Hosted speech synthesis and recognition behind ports; own pronunciation dictionary; AAC | 11 | Accepted, amended; voice conditional on the listening comparison |
| [0015](0015-interests-fixed-themes-with-precomputed-scores.md) | Fixed themes with precomputed scores | 14 | Accepted, amended |
| [0016](0016-bridges-assembled-on-the-device-introductions-generated-per-route.md) | Bridges assembled on the device; introduction and finale generated per Route | 22 | Accepted, amended |
| [0017](0017-sync-offline-journal-and-idempotent-api.md) | A journal on the device and an idempotent API | 6 | Accepted, amended |
| [0018](0018-real-time-websocket-gateway-in-memory-fan-out.md) | WebSocket gateway in the API; fan-out in memory behind a port | 7 | Accepted, amended |
| [0019](0019-identity-firebase-authentication-with-guest-upgrade.md) | Firebase Authentication; a Guest that upgrades in place | 15 | Accepted, amended |
| [0020](0020-notifications-outbox-fcm-and-e-mail-behind-a-port.md) | Notification outbox; Firebase Cloud Messaging; e-mail behind a port | 19 | Accepted, amended |
| [0021](0021-observability-opentelemetry-and-an-own-event-pipeline.md) | OpenTelemetry; our own product-event pipeline | 18 | Accepted, amended |
| [0022](0022-entitlements-own-model-and-a-payment-port.md) | Our own entitlement model; a payment port | 20 | Accepted |
| [0023](0023-distribution-stores-deferred.md) | App stores deferred; free channels meanwhile | 21 | Deferred |
| [0024](0024-runtime-rules-under-scale-to-zero-and-the-spending-envelope.md) | Runtime rules under scale-to-zero; the spending envelope | — | Accepted, amended |
| [0025](0025-api-contract-and-versioning.md) | API contract and versioning | — | Accepted |
| [0026](0026-schema-migrations-expand-and-contract.md) | Schema migrations: forward-only, expand and contract | — | Accepted |
| [0027](0027-testing-strategy.md) | Testing strategy | — | Accepted, amended |
| [0028](0028-abuse-protection-and-rate-limits.md) | Abuse protection and rate limits | — | Accepted |
| [0029](0029-time-zones-and-opening-hours-as-city-data.md) | Time zones and opening hours as city data | — | Accepted, amended |
| [0030](0030-base-of-places-gathered-ahead-of-time-and-matched.md) | The base of Places: gathered ahead of time, matched by us, the Curator's decisions on top | 12, 13 | Accepted, amended |
| [0031](0031-keeping-the-base-of-places-current.md) | Keeping the base of Places current: Freshness Checks, Proposed Changes, history | — | Accepted, amended |
| [0032](0032-handing-a-route-to-other-map-applications.md) | Handing a Route to other map applications: links and files, built from the stops alone | — | Accepted |

## The 22 forks

| Fork | Topic | Outcome | Record |
|---|---|---|---|
| 1 | Mobile client for the Outing | Closed | 0005 |
| 2 | Web client and console | Closed | 0007 |
| 3 | Planner and verifier | Closed | 0006 |
| 4 | Travel times and routing | Closed for S1–S3. The street network on the device, and how Valhalla is served at request time for bicycle and car, are left to S4, when `OUT-23` and `RTE-18` are built | 0009 |
| 5 | Maps | Closed | 0008 |
| 6 | Synchronisation | Closed | 0017 |
| 7 | Real time | Closed for one instance. The broker for several instances is planned work behind an existing port | 0018 |
| 8 | Preparation pipeline | Closed | 0012 |
| 9 | Language models | Closed as to route and access. The model for Preparation is chosen by a comparison on ten Places | 0004 |
| 10 | Verification of statements | Closed. Thresholds are set on a labelled sample | 0013 |
| 11 | Speech | Closed. The voice family is chosen by a listening comparison | 0014 |
| 12 | Sources of Places and facts | Closed | 0011 |
| 13 | Storage | Closed | 0010 |
| 14 | Representing interests | Closed | 0015 |
| 15 | Identity and access | Closed | 0019 |
| 16 | Cloud, infrastructure as code, pipeline | Closed | 0001, 0002 |
| 17 | Shape of the back end | Closed | 0003 |
| 18 | Observability and analytics | Closed | 0021 |
| 19 | Notifications | Closed. E-mail in the cloud is switched on when a domain is bought | 0020 |
| 20 | Entitlements and payments | Closed. Real payment providers are outside the current scope (§9.1) | 0022 |
| 21 | Distribution | **Deferred** to launch planning: both store accounts cost more than the owner's spending ceiling, and their availability for the owner is unverified | 0023 |
| 22 | Bridges, introductions, finales | Closed | 0016 |

## Changes after the independent review

On 23 November 2026 two things happened after the first 23 records were written.

**The owner changed one premise.** The developer's machine is too weak for language models, and a small spend on cloud models is acceptable. ADR-0004 was revised: paid cloud models are the main route, behind the same port, through two adapters.

**An independent reviewer examined all records** against the specification and against current documentation. It was given the documents and no conclusions. It found four defects that would have stopped the system from working as written, and a longer list of gaps. The owner decided each point that had an alternative; the rest were corrected.

| What was wrong or missing | What was decided | Records |
|---|---|---|
| The workflow library polls the database every second; on the free database plan that uses up the month's compute hours and stops the whole system | Nothing polls while idle; the worker is a job that exits; one hourly trigger | 0012, 0024 |
| Cloud Run gives a service no processor time after it has answered, so "background" delivery of notifications and batching of events would never run | Work happens inside a request, in a job, or in the hourly trigger; events are staged in the database and exported by a job | 0020, 0021, 0024 |
| "Near me" sends a person's coordinates to the server, against invariant 8 of the specification | The device coarsens its position to a cell of 100–150 m; the specification was clarified | 0006, 0009, specification |
| No record summed the spending; one month of synthesis in the voice family with pronunciation control would cost about USD 51 | A spending envelope; monthly budgets as hard stops; synthesis follows the free quota | 0014, 0024 |
| Python in the worker no longer rested on a requirement once models moved to the cloud | The worker is TypeScript, an entry point of the same image | 0003, 0012, 0013, 0014 |
| Fan-out through Pub/Sub needed a subscription per instance and kept undelivered positions for at least ten minutes | Pub/Sub removed; one instance fans out in memory behind a port | 0001, 0018 |
| An open connection keeps an instance billed; a planning run would freeze Chat for everyone on the instance | Connections only in live phases in the foreground; the planner in worker threads | 0003, 0006, 0018 |
| A person registered by e-mail code would still look anonymous to Firebase and could be removed by its clean-up | Registration recorded in our database; Guests created at the first remembered action | 0019 |
| Sign-in by e-mail code is needed in S1, but e-mail was planned for S2 and needs a domain | The owner deferred the domain; recorded as a limitation of the cloud deployment | 0019, 0020, 0024 |
| Signed links do not work on a custom domain; daily dumps exceed the database plan's network transfer | Two buckets; weekly dumps plus the database's own restore | 0010 |
| Account deletion did not reach exported events and backups | Pseudonymous event keys destroyed on deletion; fixed retention of dumps | 0019, 0021 |
| A sensitive, unverified Place could leak through a bridge teaser | No teaser for such a Place | 0016 |
| Identical results on two JavaScript engines were asserted, not ensured | No floating-point code in the shared packages; both engines run in the pipeline | 0006, 0027 |
| A second container stood in front of link previews | The web's server build runs inside the API's container | 0003, 0007 |
| No decision on the API contract, migrations, tests, rate limits, or where opening hours are evaluated | Six new records | 0024–0029 |

**One proposal of the review was not adopted.** It suggested replacing Pub/Sub with Postgres `LISTEN`/`NOTIFY`. Neon's documentation states that this does not work on the free plan: the database suspends and silently drops the listening connection.

**What the review checked and found sound** includes: WebSockets on Cloud Run; public images pulled from GitHub Container Registry; the limits of the database plan; server rendering in Expo; the map binding reading a `pmtiles://` source; pronunciation markup for Russian in the chosen voice family; and the reasons given for every rejected option.

## Changes after the measurements of Minsk

On 23–24 November 2026 the city data of Minsk was built for the first time and measured ([research report 06](../research/06-minsk-city-data.md)), and further sources were measured against it ([report 07](../research/07-minsk-more-sources.md)). No measurement contradicted a decision. Five things that records assumed or left unsaid would have misled if built on as written. The owner's idea of a base of Places gathered ahead of time answered the first of them and became a record of its own, reviewed independently before it was accepted. The owner confirmed everything below on 24 November 2026.

| What the measurement showed | What was decided | Records |
|---|---|---|
| A Wikidata link exists for one routable Place in six; links made by others are sometimes wrong, and the identifiers of sources are not stable | Places have identifiers of our own; records of sources are matched by us; a Curator's decisions outrank every source and survive every run | 0030, 0011 |
| The opening-hours parser has its own table of holidays, which lacks one Belarusian holiday and the moved working days | The city's calendar is applied before parsing; hours are evaluated in the city's time zone | 0029 |
| Cut at the city boundary, the graph loses the roads to Minsk's two exclaves; a graph of the country would be fourteen times larger | A city version per city; the graph cut wider than the boundary | 0009 |
| The area of one three-hour Outing holds 709 candidates; half of all candidates are artworks and a quarter of those have no name; no record said how 709 become at most 150 | A fixed preselection rule with a ceiling per kind; an object without a name is not a Place | 0006, 0015, 0030 |
| An English name exists for 18.9 % of named Places, and for 25.6 % with Wikidata labels | Preparation proposes the name, marked as generated; a transliteration is shown until then | 0012, 0030 |
| 96 % of routable candidates have no opening hours, and most of them are seen from outside | "Seen from outside or visited inside" is an attribute with a default by kind; the warning about unknown hours applies to Places visited inside | 0029 |
| The state heritage bank adds facts for 427 Places, 232 of them with no article; page views order Places reliably at the top; Overture Maps has no opening hours; Wikivoyage and the heritage lists of Wikipedia add almost nothing | The bank and page views join the sources; the other three are not taken | 0011, 0030 |
| Belarus has 45 065 candidate Places — about 71 MB in the database, by formula | The map and Wikidata are gathered for the whole country; the Curator's queue and Preparation are opened area by area, Minsk first | 0030 |
| Tests of matching and of the survival of a Curator's decisions were in no record | Added to the suites that run on every change | 0027 |

**How the review of 0030 went.** An independent reviewer read the first draft and found two defects that would have lost data: a run could overwrite what a Curator had set, and a Place's identity could move when a source issued a new snapshot. The draft was rewritten around both. Two of the reviewer's judgements were later replaced by measurements. It advised keeping only a link to the heritage bank; the measurement showed that the bank's value is its facts. It estimated a country-wide base at 250–350 MB; the formula on measured sizes gives 71 MB.

## Changes after the product narrowed to Belarus

On 24 November 2026 the owner changed the frame of the product: it now targets Belarus only, and its base of Places must be kept up to date constantly — automatically, by agents and scheduled jobs — while staying editable by hand, with proposed edits that can be accepted, and with a history. The kinds in focus are tourist sights, cafés, hotels, parks and places of entertainment.

Two research passes and one measurement were made for it: which sources and change feeds can keep such a base current and what their terms allow; what automated checkers and their scheduling cost; and, on the map data of the whole country, how many Places of the five kinds there are, how old the data is and how much changes a day ([research report 08](../research/08-belarus-focus-kinds-and-freshness.md)). Record 0031 was drafted from them, reviewed independently, revised, and confirmed by the owner the same day.

| What was found | What was decided | Records |
|---|---|---|
| Snapshots and a ledger of runs give no history of one Place, no way to accept or reject one change, and no undo | Every change to a Place is a change record with its origin and evidence — first a Proposed Change, then applied or rejected. The records are the history | 0031, 0030 |
| Belarus has 44 641 objects of the five kinds, 72 % of them outside the six largest cities; about 78 changes a week are of a sort a person would notice | A Curator sees every such change in Minsk. From the rest of the country a Curator sees Corrections and changes to Places that have a Dossier, a Curator's decision, or a Route or a Visit referring to them. Everything else there is applied and marked as not reviewed | 0031 |
| One mass edit rewrote a fifth of the map's objects in a month | A run that would apply too much applies nothing and waits for a Curator | 0031 |
| A daily change file of the map carries no position for outlines: a café redrawn as its building would be closed and later duplicated | The map is re-read as a full extract and compared with the previous snapshot, weekly | 0031, 0011 |
| The map's volunteers edit opening hours 8 times a month for the whole country; a check by a person is recorded for 3.9 % of objects | Freshness is shown, not assumed: each attribute keeps when it was last confirmed, and a table shows it by area and kind. A list of Places to check in person covers what nothing automatic reaches | 0031 |
| One Place in ten has a website; markup states opening hours on 6.6 % of pages, the text on 42.6 % | A Freshness Check reads the websites of Places of Minsk once a quarter with a program: markup, and otherwise a pattern that shows the fragment to the Curator. No language model for now | 0031 |
| Google's terms forbid storing search results and choosing pages to read from them; Google Places, Yandex and 2GIS forbid storing their data; Booking forbids automated access; the Trade Register of Belarus is behind a state login | No investigating agent and no paid place service; four more sources examined and not taken | 0031, 0011 |
| The scheduler of the workflow library needs a process that never stops | Freshness Checks are rows of a table, dispatched by the single hourly trigger and run as jobs | 0031, 0024 |
| Hotels and places of entertainment were not kinds of Place | Both are kinds of their own. Lodging can be the start or the finish of a Route and is never a stop; entertainment without sessions is a stop; cinemas, theatres and clubs are shown near a Route | 0031, specification |

**How the review of 0031 went.** An independent reviewer found four defects that would have stopped the first draft from working as written, and the draft was rewritten around them. The daily change file could not place a redrawn café. Automatic closures outside Minsk contradicted the rule of 0030 that a Place with a Dossier, a Route or a Visit is never closed by a job. Work was routed to a Curator in areas where 0030 says there is none, so a Correction from Pinsk would never have had an outcome. And one reference per attribute could not hold both where a value came from and when it was last confirmed. Thirteen smaller points were corrected with them; the largest simplification — one way of reading the map instead of two — was the reviewer's.

**The owner's four decisions.** Lodging and entertainment take the roles above, with cinemas, theatres and clubs to become stops once their sessions can be checked. Outside Minsk a Curator reviews Corrections and protected Places only. The map is re-read weekly. And the owner changed one recommendation: the website Freshness Check was proposed with a small language model, for up to USD 2; the owner chose to start without a model — free, reproducible, no requirement failing — and to add it when entering hours by hand becomes tiresome. The spending envelope of 0024 is therefore unchanged.

## Changes after the focus moved to building the Route

On 30 November 2026 the owner moved the focus of the first stage. What the product must do well first is build a walk — choose the Places, order them so that the Route is feasible — and show it on a map. Directions between Places are left to the map application a person already uses, and a Route is handed over to it. Promenade still follows the position during an Outing, because that is what starts the Stories. Finding the way inside the app, the map without a network, bicycle and car become beta features of stage S4, after the Party and the Catalog. The owner answered four questions that fix the boundary; the answers are the first column below.

| What the owner decided | What follows in the decisions | Records |
|---|---|---|
| A Route is shown as its Places in order with the walking line between them; the way back for a person who strayed is beta | The server computes the line of every leg with the paths port and stores it with the Route (`RTE-19`). The device computes no path until S4 | 0009 |
| Replanning during an Outing stays on the device, as specified (`OUT-9…11`) | The Route Pack keeps the spare Places, their coordinates and a complete matrix of travel times among them. A leg from the person's position is estimated from them without a graph and marked as an estimate; nothing about it is sent to the server | 0009, 0006 |
| The Route Pack holds what the guide and replanning need; the map and the street network join it in S4 | The phone reads the city's map from the public bucket, as the web does; the style, glyphs and sprites ship with the application. The offline extract of the map waits for S4. The device check asks whether the phone reads the map from the bucket; the field protocol of S1 walks the Outing with the network cut, not in airplane mode | 0008, 0005, 0027 |
| A Route can be opened in the map application a person already uses | Links for Yandex Maps, Google Maps and Apple Maps and files in GPX and KML, built from the stops by shared code; a point taken from the person's position is never handed over | 0032 |
| Beta comes after the Party and the Catalog | Stage S4 becomes "beta: the way in the app, without a network, bicycle and car" and keeps what it had | specification §7 |

**What stays as it was.** The planner, the verifier and the routing code still run unchanged on the server and on the device (0006), the journal still carries what was done without a network (0017), bridges are still assembled on the device from the fragments of the Route Pack (0016), and Travel Mode is still a parameter of every interface (`NFR-37`). The paths port and the format of the Route Pack are those S4 needs, so S4 adds content and restructures nothing.

**Whose words these are.** The owner decided the first column, and the targets and formats of 0032 with the plan of the change. The rules in the second column that the owner did not state — the estimate of a leg from the person's position, the complete matrix in the Route Pack, how a link treats a start taken from the position — are the author's and wait for the owner's reading. Two independent reviewers read the change; the first draft of the estimate had the server correct it from a coarse cell, which would have told the server where a person was during an Outing, and that was removed.

**What the change costs.** Until S4 an Outing needs the network for map tiles that were not yet shown, a leg from the person's position is an estimate, and a replanned leg is drawn straight until its line arrives. These are recorded as limitations below.

## Changes after the emphasis moved to local development

On 1 December 2026 the owner said three things. The emphasis is on local development now. Models should be free as far as they go, and where quality asks for more the owner will pay — a host of many models such as OpenRouter, or other providers, the voice of the guide first of all. And what matters most is a product that is easy to change and extend, its models above all: easy to swap, easy to try.

| What the owner decided | What follows in the decisions | Records |
|---|---|---|
| The emphasis is on local development | Real data is made where the development is: the base of Places of the country, the first city, its Dossiers, Stories and Narrations are gathered and prepared in the local environment, with the owner's keys, and moved to the cloud by one repeatable command — a dump of the database and a copy of the content-addressed files. The cloud is built after the guided Outing. Reachability from Belarus is still checked before sign-in and push are built on it | work plan; 0010, 0012 as they stand |
| Free models first; a paid one when quality asks for it | A free tier is the default for every task. A paid model or voice is put to the owner with what it gives and what it costs, and bought case by case. OpenRouter is a host of the OpenAI-compatible adapter. Synthesis follows the free quota unless the owner approves spending for the voice | 0004, 0014, 0024 |
| Models must be easy to change and to try | Which model does which task, and which provider and voice speak each language, is configuration that is data (`NFR-39`): rows of a table, changed through an audited endpoint with no build and no release, a key never among them. The harnesses of the model comparison and of the listening comparison stay as tools: any candidate against the current one, on a fixed sample, side by side with its cost | 0004, 0014 |

**What did not change.** The ports were already there (`NFR-23`), nothing automatic calls a paid service (0027), every artefact records the model that made it (0004), and every paid quantity has a budget that stops the work (0024). No model runs on the developer's machine as part of the product (0004, point 6): "local" is where the product and its data live, not where the models run.

**How the review went.** An independent reviewer found the first draft of the move to the cloud incoherent with records 0026 and 0012 — it applied migrations itself, called a database dump repeatable, and left workflows running on both sides — and found the configuration of models placed in the source tree, where a change would have been a release. Both were rewritten; the real data of the local environment also got a home and a backup of its own, being the only copy until the move.

**What the change costs.** The data is moved once instead of being made in the cloud, and the measurements that need the cloud — idle cost, latency, reachability from Belarus, the sizes against the free allowances, the reference Outing walked with a phone — come later than they did.

## Changes of 3 December 2026

On 3 December 2026 the owner said that the popularity of a Place should rest neither on one source nor on Wikipedia alone; that while the product is local and has no users, data of a service whose terms forbid storing it may be kept, the rights to be bought before anything is published; and accepted the seventh shared package that step S1.1-07 had built by default.

| What the owner decided | What follows in the decisions | Records |
|---|---|---|
| Popularity is a composite of swappable Sources behind a port. Which are on is configuration, as for the models. An open base — QRank and significance — always runs; restricted Sources are added above it | *Attention* (QRank; review counts of place services when switched on) and *significance* (heritage category, Wikivoyage, `tourism=attraction`, the languages of a Place's articles, the Key Places) are joined into an integer from 0 to 10 000, so that either raises a Place and neither lowers it. A Place a Source lacks is unknown to it, unless the Source covers that kind there and the Place was looked for. Every observation keeps its Source, snapshot, match and licence; the city version names its configuration. Popularity is a measurement, not a change record | 0015, 0011, 0031 |
| Data of a service whose terms forbid storing it may be kept while the product is local | A place service may be a restricted Source of popularity: kept apart, never on the request path, licensed or switched off before a city version leaves the local environment. The rule of §4.3 of the specification says so | 0011, 0015; specification §4.3 |
| A seventh shared package, `geo` | The code that computes with coordinates and that the API and the app both import is a package of its own, kept out of `planner`, `verifier` and `routing` | 0005 |

**What did not change.** The planner and the contract read the same integer, and the planner still tells apart the most popular quarter of a request's candidates. Nothing external is called on the request path (0011, point 7). No restricted Source is switched on: which, if any, is decided after research report 09 and a measurement on a sample of Places.

**How it was decided.** The owner chose the composite over four other options — QRank alone, a composite of open signals with a formula in code, the Curator's Key Places as the main signal, and popularity from the product's own Visits — and then chose, among the options put to the owner, how the number is formed, what a Place missing from a Source counts as, and how provenance is kept.

## Changes of 4 December 2026

At the gate of S1.1 the critic noticed that the web's map, centred on "You are here", asks the public bucket for the street-level tiles around the person, so that the object store learns roughly where the person is. `NFR-14` keeps the track, the start and the finish from the server and says nothing of tiles.

| What the owner decided | What follows in the decisions | Records |
|---|---|---|
| Until S4 the tiles a map asks for may tell the server the area a person looks at | A recorded limitation, below. No part of the product reads which tiles were asked for | 0008 |
| From S4 the device holds the map of the whole city | Point 4: the PMTiles of the whole city is downloaded with the Route Pack and read as a local file, so that a map following the person asks the server for no tile (step S4.1-01). The map of Minsk at zoom 15 is 18.9 MB, well inside the Pack's 150 MB (`NFR-8`) | 0008 |
| Mark what the check on Android saw | "Not verified": MapLibre Native reads the archive from the public bucket by range requests on Android, seen on an Android 15 emulator on 4 December 2026; the iPhone remains | 0008 |

**What did not change.** `NFR-14`, and the coarse cell in which a start or a finish taken from the person's position is sent. The web reads its tiles from the bucket as before.

**How it was decided.** The owner accepted the recommendation made at the gate of S1.1.

At the same gate the critic read the ten Routes of the first city as outings and found them short of what a person who knows the city would walk: a dislike and the rule against monotony left forty minutes of three hours, the first option took nearly every Place, no Route went inside, "Which places" changed almost nothing, and a Place nothing is known of was called little known. The owner decided how the planner weighs a Route; step S1.1-11 builds it, and the numbers are a new version of the planner's configuration.

| What the owner decided | What follows in the decisions | Records |
|---|---|---|
| A long visit is worth more than a short one, and a visit inside more again | Point 3: the worth of a Place grows with its visit, more slowly than the visit, and gains a share when the request allows going inside; what a Place is worth by itself stays below what a liked theme adds | 0006 |
| Monotony costs and does not rule | Point 3: a penalty weighed against worth, no longer compared before it, and counted over the category of a Place — what a person sees it as — rather than over its kind, of which one holds nine Places in ten | 0006 |
| The first option leaves Places to the others, and no option is a stub of it | Point 5: a cap on the share of Places the first option takes; an option that takes much less time than the first is not offered, however many Places it holds | 0006 |
| A Route does not open at the door | Point 3: a Place right at the start is not the first stop unless it is pinned | 0006 |
| "Which places" visibly changes the first option | Point 7: only the Places some Source knows are ranked, one no Source knows stands in the middle, and at the setting fully to one side popularity weighs as one liked theme | 0015 |
| A Place nothing is known of is not called little known | Point 4: it is on the way, with time to look in | 0015 |

**What did not change.** That the planner is one deterministic search with a verifier beside it, `RTE-15` and `RTE-14` as written, and the kinds of Place.

**How it was decided.** The owner accepted the recommendations made at the gate of S1.1 and, before the step, those on how monotony and popularity are counted. On the same day, after the twelve requests of the first city were planned with the step's planner, the owner decided two more: a stub is told by its time alone, because counting its Places took the second and third options from a request whose first option held three stops and whose second an hour in one museum; and a Place by itself is worth less than a liked theme, because a gallery nobody asked for and a market had made four hours for a person who likes nature and views.

## Changes of 6 December 2026

On 6 December 2026 the owner took the plan of increment S1.2 apart and put it together again in an order that follows what is used first. Editing a Route could not be computed on the device as planned, because the device and the web hold no street graph and no matrix of travel times.

| What the owner decided | What follows in the decisions | Records |
|---|---|---|
| Where edits are computed: the saved version carries the matrix of its stops and spare Places; remove, move, pin and replace run on the device and the web, also without a network; add from the map, the Custom Place and rebuild ask the server | A saved or offered Route version carries the travel times among its stops and a few spare Places, how many being configuration; the device edits over them with the shared planner and verifier | 0009 |

**What did not change.** The planner, the verifier and the routing code are the same on the server and on the device (0006), a Route Pack still carries its own complete matrix (0009, point 5), and every edit is a new version with a pointer to its parent (0017, point 4).

## Changes of 13 December 2026

On 13 December 2026, preparing stage S1 to be shown to investors without lowering the quality of anything built, the owner moved the boundaries of stages S1 and S2: the Party's agreement on a Route moved into S1, and the local imitation of the cloud, feedback with the notifications of `NTF-1`, the measures and the operations moved to the start of S2 (specification §7.1; the plan's change log).

| What the owner decided | What follows in the decisions | Records |
|---|---|---|
| The notifications of S1 — Stories ready and the outcome of a Correction (`NTF-1`) — move to S2, and with them the push channel built for them | Point 2: push on Android comes in S2 (steps S2.0-11 and S2.0-15), no longer in S1 | 0020 |

**What did not change.** The outbox, the `Notifier` port and its three channels; e-mail for sign-in codes from S1; push on the iPhone waiting for an Apple membership. The other records hold as written.

**How it was decided.** The owner decided the layout of the stages; this amendment follows from it.

The same day, when the base of Places was first gathered and matched through change records (step S1.3-04), the owner asked that the origins of a change record be written as the base has them.

| What the owner decided | What follows in the decisions | Records |
|---|---|---|
| A change record has six origins: the four of a Source, a Freshness Check, a Correction and a Curator, and two the base gives itself — a value it derives (a transliterated name, a parent the boundaries give) and a name Preparation proposes | Point 2 names the six; point 3 says what the evidence of the two is; point 11 applies a parent the boundaries give, as it applied the two kinds of name already | 0031 |

**What did not change.** One path for every writer of a Place, the states of a record, and the rest of the table of point 11.

## Changes to the specification

Two clarifications were made in [PRODUCT-SPEC.md](../PRODUCT-SPEC.md) on 23 November 2026, at the owner's instruction, and are recorded in its decision log.

| Where | Before | After |
|---|---|---|
| Invariant 8 (§3.6), `NFR-14`, the start rule of §4.5 | Coordinates of a person never reach the server, except shared positions | Exact coordinates never reach the server; a start or finish taken from the person's position is sent as a cell of 100–150 m |
| `NFR-4` | 3 s at the 95th percentile on the server | 3 s on a warm instance; 6 s for the first request after an idle period |

Three places were examined and left unchanged:

- **`ACC-3`, e-mail one-time code.** Firebase offers an e-mail link, not a code. The requirement stands; a small module of ours provides the code (0019).
- **`KNW-7`, bridges "generated for a Route".** Met by assembly per Route on the device and generation of the introduction and finale on the server (0016).
- **`KNW-13`, back-transcription.** Kept as written, with one caveat recorded in 0014: it cannot hear a wrong stress in a word spelled the same either way.

Two may need a change later, and are not changed now:

- **The rule of §4.7 that other audio is lowered while a Story plays.** If lock-screen controls force exclusive audio on a platform, other audio is paused instead. The device check decides (0005).
- **"Never stored" for shared positions (`PTY-15`).** It holds literally while positions exist only in one instance's memory. A broker between instances would hold an undelivered position briefly; the specification must say whether that is permitted before the broker is introduced (0018).

**Words, 24 November 2026.** Three changes were made in the [glossary](../../GLOSSARY.md) at the owner's instruction and noted in the specification's decision log. No requirement was changed.

| Term | Before | After |
|---|---|---|
| Key Place | Used in two definitions, defined nowhere | A Place on the list a Curator keeps for a city, seeded from page views and heritage category |
| Coverage | "…the share with known opening hours" | Known opening hours are counted over Venues and Places that are visited inside |
| Source | Not a term | A body of data outside the product from which records about Places and facts are gathered, with its licence |

**Scope, 24 November 2026.** Made at the owner's instruction with record 0031, and noted in the specification's decision log.

| Where | Before | After |
|---|---|---|
| §1.5 Market; §1.3; stage S5 | "Belarus first, then the CIS"; "Other cities" | "Belarus only"; "Other cities of Belarus" |
| §8 and §13 | Several payment providers because the model "must work across markets" | The research finding that Belarus alone is unlikely to sustain the product is kept beside the owner's decision, as a risk |
| §3.2, kinds of Place | sights, nature, Venues, markets, memorial plaques | adds lodging and places of entertainment, with their roles in a Route |
| §9.1, later directions | "Scheduled events, bookings, tickets" | adds cinemas, theatres and clubs as stops, once their sessions can be checked |
| §4.3 | — | `PLC-12` history and undo; `PLC-13` Proposed Changes; `PLC-14` freshness shown by area and kind |
| §4.11 | — | `CUR-12` the queue of Proposed Changes, the history of a Place, the table of Freshness Checks |
| §4.1, account deletion | removes the User's Corrections | adds: the history of changes keeps no text and no author of a Correction |
| Glossary | — | **Proposed Change**, **Freshness Check** |

**Popularity, 3 December 2026.** Made at the owner's instruction with the amendment of record 0015, and noted in the specification's decision log.

| Where | Before | After |
|---|---|---|
| §4.3, the first rule | Data of commercial map services is used only for checking freshness and is not stored against their terms | The same, and while the product runs only in the local environment such data may be kept as a restricted Source of popularity, licensed or switched off before a city version leaves the local environment |

## Recorded limitations

Each follows from a decision of the owner and applies until the stated condition changes.

| Limitation | Until | Record |
|---|---|---|
| Push notifications and, probably, Sign in with Apple cannot be exercised on a real iPhone; they are accepted on Android and the web | A paid Apple account is bought | 0020, 0023 |
| Sign-in by e-mail code and e-mail to Guests work in the local environment only; the cloud deployment offers Google sign-in | A domain is bought | 0019, 0020, 0024 |
| Public files are served from an address meant for development, with a rate limit | A domain is bought | 0010 |
| Real time runs on one instance, about a thousand simultaneous connections | The broker adapter is written | 0018 |
| Reminders and retried notifications are accurate to the hour | A faster trigger is decided | 0020, 0024 |
| Builds reach iPhones only through the owner's Mac, re-signed every seven days | A paid Apple account is bought | 0023 |
| Outside Minsk the base of Places is assembled automatically and reviewed by nobody; the console shows it as such | An area is opened to a Curator | 0030 |
| The state heritage bank states no terms of reuse: its facts are cited, its text is not published | Its terms are read with the register of §9.3 | 0011, 0030 |
| Opening hours of most Places are as old as their last confirmation; nothing automatic renews them | People send Corrections, or a Curator confirms in person | 0031 |
| The website Freshness Check uses no language model: where a page has no markup, the Curator reads a fragment and enters the hours | Entering hours by hand becomes the bottleneck | 0031 |
| Cinemas, theatres and clubs are shown near a Route and are not stops | A source of their sessions is found | 0031 |
| During an Outing the map needs the network for tiles not yet shown; the guide, Visits and replanning do not | Stage S4 puts the map into the Route Pack | 0008 |
| The tiles a map asks for tell the object store the area a person looks at — roughly where the person is when the map follows "You are here" | Stage S4 puts the map of the whole city on the device | 0008 |
| A leg from the person's position is an estimate, and a leg replanned without a network is drawn straight until its line arrives | Stage S4 puts the street network on the device | 0009 |
| A Route handed to another map application is limited to the stops one link of that application holds; longer Routes go in parts or as a file | The provider changes its limit | 0032 |

## Minsk and Belarus first

The owner restated on 23 November 2026 that the emphasis is on Minsk and Belarus, and on 24 November narrowed the market to Belarus only ([what changed](#changes-after-the-product-narrowed-to-belarus)). This is how the decisions hold to it, and what it adds to the work ahead.

**Already in the decisions**

- What is built and measured first is Minsk: its city data, the reference Outing, the ten Places of the model comparison, the names of the listening comparison (0004, 0014 and the checks below).
- Reading Belarusian-language sources is the first criterion of the model comparison, because most of what is written about Belarusian places is written in Belarusian (0004, 0011).
- Providers were filtered by whether their terms allow serving people located in Belarus (0001, 0004, 0014).
- City, region, time zone and public holidays are data (0010, 0029). The generality that other cities will need is a property of the data model and is not built ahead of need.

**Not yet established for Belarus**

- **Whether the services a phone or a browser talks to directly answer from Belarusian networks** — sign-in, the address of the API and the web, push, file storage. They were tested on 23 November 2026 from a network in Poland only, which says nothing about Belarus. It takes a device in Belarus.
- **Field work in Minsk needs a person in Minsk.** The developer works from Poland. The device check can be done anywhere, on a test area built from local map data — a city is data. The reference Outing and the calibration of `NFR-3`, `NFR-5` and `NFR-7` cannot.
- **Phones without Google services** receive no push through Firebase Cloud Messaging. How common they are among people in Belarus was not measured. The Invitation page that always shows the current state (`NTF-4`) covers them.
- **Payment providers and distribution channels usable in Belarus** are launch decisions (0022, 0023).

## Checks that come before building on a decision

These are small and decide whether a fallback written into a record is needed.

| Check | Decides | Record |
|---|---|---|
| **Device check** on the owner's iPhone and Android phone: an hour with the screen locked — triggers from the JavaScript engine, a Story starting by itself with lock-screen controls, whether other audio is lowered or paused, the planner within two seconds, the map from a local file | Whether the Outing engine stays in TypeScript or moves into a native module | 0005, 0006, 0008 |
| **Comparison of models** on ten Places of Minsk, read by the owner | The model for Preparation | 0004 |
| **Listening comparison** of 20–30 phrases with Minsk names, including whether pronunciation hints take effect in Russian and how often stress is wrong in ordinary words | The voice family; whether an automatic stress step, and with it a Python job, is needed | 0014, 0003 |
| **Reachability from Belarus:** a person in Belarus opens a test page that calls each service a phone or browser talks to directly | Whether any of them must be replaced behind its port. Since 1 December 2026 the check comes with the cloud, after the ports for identity, push and files exist and before registration, sign-in and notifications are built on them | 0001, 0010, 0019, 0020 |
| **Links on both phones:** a Route of twenty stops opened in Yandex Maps, Google Maps and Apple Maps by its link, and a GPX and a KML file passed to them, on the owner's iPhone and Android phone | How many stops one link holds for each application; whether the application or the browser opens; which applications take a file | 0032 |
| **A labelled sample** of sentence–fact pairs in Russian and English | Thresholds of the statement check; the first reading of `NFR-18` | 0013 |
| **Measurements:** database compute hours per idle day and per test day; cold-path latency end to end; instance hours held by connections during a test Party; size of a map extract of central Minsk; size of the pedestrian graph and matrix in memory; database size after a first Preparation run | Whether the free allowances hold; the cold-start threshold of `NFR-4`; the Route Pack budget (`NFR-8`); instance memory | 0024, 0010, 0008, 0009 |

**Measured since** (research reports 06 and 07, on the developer's machine): the map of central Minsk is 3.2 MB and of the whole city 18.9 MB; the pedestrian graph of Minsk is 11.4 MB; a search from one point over the whole city takes 74–86 ms. The other measurements of the last row are still to be made.

**Scope, 30 November 2026.** Made at the owner's instruction with record 0032, and noted in the specification's decision log.

| Where | Before | After |
|---|---|---|
| §0, §7 stage S4 | "Bicycle and car" | "Beta: the way in the app, without a network, bicycle and car"; scenario SC-4 moves to it |
| §1.1, §1.3 | "navigation … and everything working without a network"; "in airplane mode" | the Route on a map, handed to the map application a person already uses; the guide no longer depends on the network once the Route Pack is downloaded; airplane mode in S4 |
| §2.3 | — | SC-10, the Route in the map you already use; a scenario of S1 |
| §4.5 | — | `RTE-19`: every Route carries the walking line of its legs, computed on the server; shown to others without a leg that touches a point taken from the person's position |
| §4.6 | — | `EDT-9`: a Route is handed to another map application as a link and as a file; only its stops leave the product |
| §4.7 `OUT-12`, rule T5 | S1 | the way back and rule T5 in S4; "never reset by straying" stays in S1 |
| §4.7 `OUT-14` | the Route Pack holds the map and the local network of streets | it holds Narrations, texts, sources, photos, spare Places and travel times; the map and the street network are `OUT-23`, in S4 |
| §4.7 `OUT-15` | the whole Outing in airplane mode | the guide, Visits and replanning survive a lost network in S1; the whole Outing in airplane mode in S4 |
| §4.7 rules | — | until S4 a replanned leg is drawn straight until the server supplies its line |
| `NFR-8` | ≤ 150 MB; completed in airplane mode | ≤ 150 MB with the map (S4); without it the size is measured in S1 |
| Glossary | Route Pack: "everything an Outing needs to work without a network"; Quiet Mode: "only the Route and navigation" | Route Pack: what the guide and replanning need, and from S4 the map and the street network; Quiet Mode: "only the Route on the map and the person's position" |

Examined and left unchanged: `OUT-2` (the remaining distance is read from the line of the leg), `OUT-9…11`, `OUT-16`, `KNW-7`, `ENT-2`.

**Frame, 1 December 2026.** Made at the owner's instruction and noted in the specification's decision log.

| Where | Before | After |
|---|---|---|
| §1.5 | — | "Local first": what can be built, filled with real data and judged in the local environment is, before the cloud |
| §1.5, minimal spend | free tiers only | free tiers first; a paid model or voice is the owner's decision, case by case |
| §5.6 | — | `NFR-39`: models, providers and voices are configuration that is data; a candidate is compared with the current one before it replaces it |

## Decisions left for later stages

- **S3 — content from Users:** upload and storage of Catalog covers (`CAT-4`), automatic screening of titles, descriptions and names (`CAT-5`).
- **S3 — "ask the guide"** (`KNW-22`): where a spoken question is recognised, and how the pre-generated answers for use without a network are produced and packed.
- **S3 — payments:** which providers get adapters behind the payment port (0022).
- **S4 — Valhalla:** whether bicycle and car need it as a service at request time (0009).
- **S4 — the way inside the app:** how the way back to the Route is shown and spoken, and where triggers on the approach are placed (0009, `OUT-12`, rule T5).
- **Scale — the broker adapter** for real time on several instances, with the clarification of "never stored" (0018).
- **Launch — distribution, a domain, and the register of §9.3** (0023).
- **When needed — a language model in the website Freshness Check:** its place in the workflow is kept (0031).
- **Later — cinemas, theatres and clubs as stops:** it needs a source of sessions whose terms allow reading it; none is known (0031).

## Unverified facts the decisions rest on

Each record lists its own. Collected here, most consequential first.

**Platform behaviour**
- Automatic start of a Story from the background together with lock-screen controls on iOS; Apple documents no guarantee (0005).
- Behaviour after a person force-quits the app on iOS; only forum reports exist (0005).
- Battery use with location and audio together; no published measurement was found for `NFR-7` (0005).
- Whether Google Play accepts the precise-location declaration for a walking Outing (0005).
- Whether a Firebase user upgraded by our e-mail module leaves the anonymous state, on the emulator and in the cloud (0019).

**Free allowances**
- Database compute hours and network transfer actually used; exhaustion is an outage (0024, 0010).
- The current always-free figures of Cloud Run; localised pricing pages disagree (0024).
- That 1 GB of database and 10 GB of object storage hold Minsk and its events (0010, 0021).

**Performance and size**
- Planner time on a mid-range phone, and the heuristic's distance from the optimum on our problem shape (0006).
- Cold-path latency against the 6 seconds of `NFR-4`; real-time latency against `NFR-13` (0003, 0018).
- Size of a Route Pack cut and search times on a cloud instance; the map, the graph and search times of Minsk on the developer's machine are measured (0008, 0009).
- Size of the base of Places in the database: 71 MB for the country is computed from measured sizes, not loaded (0030).

**Quality**
- Which model reads Belarusian sources and writes grounded Russian and English best; no evaluation exists (0004).
- Accuracy of the entailment model on statements against facts in Russian (0013).
- Whether pronunciation markup changes the output of Russian voices; stress in ordinary words; quality of voices on names (0014).
- Whether a small model reaches the 90 % of `NFR-36` for Wish interpretation (0004).
- Accuracy of walking times from our own graph against real Outings (`NFR-3`) (0009).
- Precision of matching Places by position and name beyond a sample of forty; the number of decisions left to a Curator (0030).
- How often a Place deleted on the map is drawn again; how often the fragment a pattern finds on a website is the Place's opening hours; the map's change rate over a year — 52 days were read (0031).

**Prices**
- Model prices beyond the day they were read; minimum top-ups; the price of hosted speech recognition on the provider's own page (0004, 0014).
- Prices of scheduler jobs, secret versions, alert conditions, an instance-hour beyond the free allowance, a domain (0024).

**Providers: availability and terms**
- Whether a resident of Belarus can open Google Cloud billing; the decisions assume the account registered in Poland that the owner said is available (0001).
- That no country restriction applies to generative models on Google Cloud: none was found (0004).
- That Belarus is not "comprehensively sanctioned" in the sense of the clauses of the hosted model services — a legal reading, deferred with §9.3 (0004).
- Country terms of Neon and Cloudflare beyond general sanctions clauses; whether the owner's card is accepted by each provider (0010).
- What the terms of the state heritage bank allow; its site states nothing (0011, 0030).
- Apple Developer Program enrolment and payouts for either country; what a free Apple account can do beyond installation on one's own device (0019, 0020, 0023).

**Absences that were not proven, only not found**
- An e-mail one-time code method in Firebase (0019).
- An official statement about access to the Terraform registry from Belarus; the registry answered from the owner's machine (0002).

## Still unverified from §10.4 of the specification

| Item of §10.4 | State |
|---|---|
| Cloud accounts, map platforms, model and speech providers for a Belarus-based developer | Checked on providers' pages; results in 0001, 0004, 0008, 0014. Open points are listed above |
| Store developer accounts | Partly checked; open; decision deferred (0023) |
| Background location on the latest iOS; the Android 17 location rule | Documented rules established (0005); behaviour on devices awaits the device check |
| Battery use with location and audio | No published measurement; to be measured |
| Russian and Belarusian speech on names | Awaits the listening comparison (0014) |
| Cafés, bars and restaurants of Minsk in OpenStreetMap | Measured: 1 955 objects, 68.3 % with opening hours (0011, research report 06) |
| Direct competitors for a route for a group; voices of real users | Outside the scope of architecture decisions |
| Legal statements | Deferred by the owner (§9.3); not examined |
