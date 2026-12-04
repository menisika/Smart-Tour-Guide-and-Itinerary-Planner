# 0015. Interests: a fixed list of themes with scores computed once per Place

| | |
|---|---|
| **Status** | Accepted — confirmed by the product owner on 22 November 2026 |
| **Amended** | 23 November 2026, confirmed by the owner — a deterministic fallback score for Places that have not been prepared. See [what changed](README.md#changes-after-the-independent-review) |
| **Amended** | 24 November 2026, confirmed by the owner — after the measurements of Minsk: a popularity value is stored beside the theme scores. See [what changed](README.md#changes-after-the-measurements-of-minsk) |
| **Amended** | 3 December 2026, confirmed by the owner — popularity is a composite of swappable Sources behind a port: an open base that always runs, and restricted Sources added above it by configuration. See [what changed](README.md#changes-of-3-december-2026) |
| **Amended** | 4 December 2026, by the owner's decision at the gate of S1.1 — the planner ranks only the Places some Source knows and weighs popularity as one liked theme; a Place nothing is known of is said to be on the way. See [what changed](README.md#changes-of-4-december-2026) |
| **Fork** | #14 "Representing interests" ([PRODUCT-SPEC §10.2](../PRODUCT-SPEC.md#102-decision-forks)) |
| **Requirements** | `PRF-2`, `RTE-3`, `RTE-9`, `RTE-14`, `EDT-4`, `KNW-10`, `CUR-1`, `NFR-2`, `NFR-4`, `NFR-39`, `OUT-9…11` |

## Context

- Interests are a fixed list of 10–12 themes, each marked like, neutral or dislike (`PRF-2`).
- Language models may score how well a Place fits an interest; they never decide composition or order (`RTE-3`).
- Planning must be reproducible, fast, and possible on the device without a network (`NFR-2`, `NFR-4`, `OUT-9…11`).

## Options considered

| Option | For | Against |
|---|---|---|
| **A. Themes only, scores computed once in Preparation** | No model call when a Route is planned; reproducible; works offline; explanations fall out of the same numbers | Coarser than semantic similarity |
| **B. Themes plus embeddings and a vector index** | Finer matching of a Wish to Places; subtler "similar" suggestions | Another model and another source of irreproducibility to control; no requirement of S1–S3 fails without it |

## Decision

Option A.

1. **Each Place has a score per theme**, computed once during Preparation by the language model from the Dossier and the source tags, and adjustable by a Curator. A Place that has not been prepared yet has a deterministic score derived from its kind and tags, so a Route can be built before any Preparation (`RTE-17`); the model's score replaces it in a later version of the city data.
2. **Scores are stored with the model version in the published version of city data** ([ADR-0010](0010-storage-postgres-on-neon-and-objects-in-r2.md)). Planning reads them; it calls no model.
3. **A Profile is a weight per theme** (like, neutral, dislike); a Wish, once interpreted ([ADR-0004](0004-language-models-cloud-hosted-behind-a-port.md)), adjusts weights and constraints for one request.
4. **"Why it is here" (`RTE-9`)** names the themes that contributed most to a Place's score in this Route. A Place that no liked theme and no known popularity speaks for is said to be on the way, with time to look in; a Place no Source knows is never called well known or little known.
5. **"Replace with similar" (`EDT-4`)** ranks candidates by closeness of theme scores, kind and distance, among Places that keep the Route feasible.
6. **"More" blocks (`KNW-10`)** are tagged with themes from the same list.
7. **A popularity value per Place** — an integer from 0 to 10 000 — is stored beside the theme scores in the city version. It orders the Curator's queue (`CUR-1`), seeds the Key Places and takes part in the preselection of candidates ([ADR-0006](0006-planner-one-deterministic-heuristic-and-an-independent-verifier.md)); the planner ranks the candidates of a request that some Source knows by their value, and puts a candidate no Source knows in the middle, neither popular nor off the beaten path; with the familiar ↔ unusual setting fully to one side, popularity weighs as much as one liked theme (`RTE-14`). It is a composite of several Sources, not one:
   - **Each Source of popularity is a connector behind one port**, as every Source is ([ADR-0030](0030-base-of-places-gathered-ahead-of-time-and-matched.md), point 5). They fall into two families. *Attention* is how many people look at a Place: the views of its Wikidata item across the Wikimedia projects (QRank) and, when switched on, the number of its reviews in a place service. *Significance* is what is recorded about it: its heritage category, a listing in Wikivoyage, the map's `tourism=attraction`, the number of languages it has an article in.
   - **The open base always runs.** QRank and the significance markers are open, stored like any Source and on in every configuration. A *restricted* Source — a service whose terms forbid storing what it returns — is switched on above the base, never in its place.
   - **One number, in three steps.** A count becomes its percentile among the Places of the same city and kind group; a marker becomes a value set by configuration; a rating is stored and is not popularity. Attention is the weighted mean of the Sources that know the Place, drawn towards a low prior when few of them do. Significance is the strongest marker the Place has. The two are joined so that either can raise a Place and neither lowers it: `1 − (1 − attention) × (1 − s × significance)`, where `s` below 1 keeps significance alone under the top of attention.
   - **A Place a Source does not have is unknown to that Source** and takes no part in the mean — unless the configuration says that the Source covers that kind in that area and the Place was looked for there and not found; it then counts as the least popular. A match below the strict threshold of ADR-0030 is unknown, never absent. A Place no Source knows has the prior.
   - **What is on is configuration, as the models' is** ([ADR-0004](0004-language-models-cloud-hosted-behind-a-port.md), `NFR-39`): the Sources, their weights, the kinds and areas each covers, the marker values, the prior and `s` are rows of a versioned table, changed without a release. The city version names the configuration it was computed under, and the same observations under the same configuration give the same values (`NFR-2`). The starting values are calibrated on a set of Places the owner has judged.
   - **Provenance.** Every observation is stored with its Source, its record there, the period it measures, the snapshot it was read from, how it was matched and how surely, and whether its licence is open or restricted. The base keeps each Place's composite with the part each Source contributed. The city version carries the integer only, and names the configuration and the snapshots it rests on. Popularity is a measurement, not an attribute a person sets: its changes are not change records of [ADR-0031](0031-keeping-the-base-of-places-current.md), and its history is its observations. A Curator speaks through the Key Places, which count as a significance marker.
   - **Restricted data stays separable.** Observations of restricted Sources are kept apart from the open ones, outside git, and can be deleted Source by Source. A city version computed with a restricted Source is marked so and does not leave the local environment — not to the cloud, not to a device — until the configuration records the right to it. Switching the Source off and rebuilding gives a version without it.

Embeddings and vector search are not introduced. They would look good in a list of technologies, but on S1–S3 no requirement fails without them.

## Consequences

- Changing the list of themes is a data migration: every Place is re-scored.
- Scores from a new model version produce a new version of city data; Routes built on the old version stay reproducible against it.
- If Profile suggestions (`PRF-8`) or influence of ratings (`FBK-5`) later need similarity between people or Places, this decision is revisited then.
- Adding or dropping a Source of popularity is a row of configuration and a rebuild of city versions; the planner and the contract do not change.
- A restricted Source is licensed or switched off, and the versions rebuilt, before a city version leaves the local environment.

## Not verified

- Which restricted Sources cover Minsk, at what cost, and whether any of them brings the most popular quarter closer to a person's judgement than the open base does. Research report 09 and a measurement on a sample come before one is switched on.
- The window and the publication schedule of QRank.
- The starting weights, the marker values, the prior and `s`.
