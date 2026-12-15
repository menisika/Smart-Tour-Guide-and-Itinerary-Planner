# The small fixed city

ADR-0027 (point 11) and ADR-0030 (point 13) ask the local environment to build "a small fixed city": a tiny, unchanging town that the base of Places, the planner and everything after them run against, with no network and no real source. This folder is that town.

It is invented. Its names name nothing real, it lies at a point of open sea, its time zone is one whose name is no place, and its prices are in `XTS`, the currency code kept for tests. It is loaded like any other city: nothing in the code or in a test names it.

## What is here

| Path               | Holds                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Since   |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| `seed/`            | The town as a seed: six JSON files in the format of `src/modules/places/internal/seed-format.ts`                                                                                                                                                                                                                                                                                                                                                                                      | S1.1-02 |
| `expected.json`    | What the base must make of the seed — parents, Territories without an Entrance, which hours are known — by key                                                                                                                                                                                                                                                                                                                                                                        | S1.1-02 |
| `streets/`         | The streets of the town, drawn by hand as a map extract                                                                                                                                                                                                                                                                                                                                                                                                                               | S1.1-06 |
| `seed/popularity/` | What each Source of popularity says of the town, one file per Source, by key                                                                                                                                                                                                                                                                                                                                                                                                          | S1.1-11 |
| `../sources/`      | What the Sources of the town were recorded to answer for the reader of extracts — an extract with cases of its own, Wikidata — and the connectors of S1.3-03 are tested on                                                                                                                                                                                                                                                                                                            | S1.3-03 |
| `sources/`         | The town as its Sources give it, which the job `fixed-city` gathers and matches in place of loading the seed: every Place of the seed drawn as an object of the map, with an unnamed artwork beside them (`town.osm.json`, written with the streets into `town.osm.pbf`), its Wikidata (`wikidata/`), the gathering file of its invented country (`gathering.json`), the answers its doubles serve (`recordings.json`), and the decisions its Curator made (`curator-decisions.json`) | S1.3-04 |

**Its photographs** (S1.11-01). Four of its Wikidata items name an image (`P18`): the town hall, the history museum and the old bridge name real files of Wikimedia Commons under CC0 — a town hall in Pierrefonds by Jebulon, the MAP museum site in Sint-Niklaas and a stone aqueduct in Limbourg by DimiTalen — whose answers of the Action API at the two widths a photograph is kept at, and the thumbnails they name, were recorded on 14 December 2026 in `sources/commons/`; the planetarium names a file written by hand under the GFDL alone, which is refused. The other items name none. `job fixed-city` reads them last, through the answers of `sources/recordings.json`, so a web walk of the town shows three photographs on its stops, and the sign of the kind on the others.

**Gathered, not loaded.** `job fixed-city` takes from `seed/` only the frame of the town — its regions, calendar, city and areas — and gathers its Places from `sources/` as a real city's are gathered (S1.3-04): the map makes a Place of every named object of a kind the base keeps, and none of the unnamed artwork; Wikidata is matched to them, the old bridge's English name comes from it, and an item 45 m from the clock tower whose name is only alike is queued for the Curator of the old town; a Place no Source names in English is transliterated. What no Source can say — a Venue selected, a hall whose Story is offered by a prompt, a radius, a visit time, a price, a parking point, a theme score, the status of the watchtower and of the bathhouse, the greenhouse counted among the gardens — is the Curator's, written through the Curator's path from `curator-decisions.json`. The town so gathered has the Places, Territories, Entrances and hours of the seed (`integration/gathering.test.ts`); a Territory's point is where the map's rules put it on its ground, and its tags are what the map writes. The seed stays: it is the base of the tests that load a town straight, and an environment that loaded it before is adopted by the gathering, every identifier kept. A Place added to the town is added to the seed, to `sources/town.osm.json` and, when no Source can say something of it, to `curator-decisions.json`.

`SeedApi.loadSeed(tx, '<this folder>/seed')` writes the seed into an empty base. It states no parent: `TerritoriesApi.assignParents` computes them from the boundaries, and `expected.json` says what must come out. A Place has no identifier before the base issues one, so everything here names a Place by its `key`, and `loadSeed` returns the identifier issued for each key.

The folder is not copied into the container image yet; add it to `files` in `apps/api/package.json` when a job reads it (S1.1-06).

## Its popularity

The town reaches no network, so no Source of popularity can be asked about it. What each Source of the open base says of it is written down by hand in `seed/popularity/`, one file per Source in the format of `src/modules/places/internal/popularity/recorded-sources.ts`: a value, or `"not-found"` for a Place the Source looked for and does not have, by the key of the Place. `PopularityApi.replayCity` composes the town's values from these files with the configuration in force, asking no Source; the Places are named again through their local name and kind, which the seed and the base share, so a town loaded before the files existed is replayed as well.

The values are chosen so that the reasons of a Route and "Which places" are judged on something (S1.1-11):

- **well known** — `town-hall` (seen most, of national heritage, listed by the guide), `history-museum`, `botanical-garden`, `market-square`, `old-bridge`, `clock-tower`;
- **little known** — `sundial`, `viewpoint` and `rose-garden` (an item QRank has no row for: the least popular), below the prior;
- **known by its tags only** — `greenhouse` and `herbarium-hall`, `tourism=attraction`; the file of `osm-tags` repeats what the connector reads from the seed, and a test keeps the two equal;
- **known by no Source** — `old-well`, `arcade-mosaic`, `memorial-plaque` and the Venues, lodgings and cinema not named: they have the prior and are marked so in the version, and a Route says of them only that they are on the way.

A Place added to the town is added to these files when a Source would know it.

## The town

Two languages, the local one first; one calendar of public holidays with days off that are worked instead, for three years; three areas — the old town, opened to a Curator, the gardens, not opened, and a strip of countryside outside every city.

The coordinates are whole steps of 0.0001° from longitude 2.000, latitude 1.000, where a thousandth of a degree is about 111 m either way. The sketch below is 1.2 km wide; `=` is an Entrance, and the letters are the Places of the table. `seed/places.json` decides, not the sketch.

```
     +--------------+              +-------------------+
     |        +----+|              |                   |
     |        | C  ||              |               H   |
     |        |    ||              |                   |
     |   B    | D  ||              |                   |
     |        +-=--+|              |                   |
     |              =              |                   |
     |              |              |         F         |
     |      A       |              |                   |
     |              |              |                   |
     |  E           |              |     G             |
     |              |              |                   |
     +------=-------+        +-----|-+                 |
                             |     |J|                 |
                             |     +-+-----------------+
                             |       |
                  U    O     =  I    |          W
                         L   | K     |
                           S +---=---+

                    N     M                P

               R              Q

                      V               Y           X


           b                    T
                                            a
                              Z
```

## The Places and what each is for

A test that needs a case takes the Place that is here for it. A Place is changed or added only together with this table, `expected.json` and the tests of the seed (`src/modules/places/internal/seed/fixed-town.test.ts`).

|     | Key                | Kind                     | Here for                                                                                                                                                                       |
| --- | ------------------ | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A   | `botanical-garden` | nature                   | The garden **Territory** of specification §3.2: paid entry, open 10:00–20:00 every day, two Entrances, a parking point for cars and one for bicycles, a theme score of its own |
| B   | `greenhouse`       | nature, inside           | Inside the garden, with a ticket of its own, closed on Mondays: no Monday stop, both prices on other days, inside both sets of hours                                           |
| C   | `rose-garden`      | nature                   | A Territory inside a Territory, with one Entrance and no Access Rules of its own                                                                                               |
| D   | `sundial`          | sight                    | Three levels down — garden, rose garden, sundial; states no hours and is bound by the garden's                                                                                 |
| E   | `herbarium-hall`   | sight, inside            | A nested Place marked **manual** — a hall inside a pavilion of the garden. Nested Places must be outdoors (§3.2), so it is no stop and stays in the base                       |
| F   | `city-park`        | nature                   | A Territory with **no known Entrance** — open on all sides, flagged for the Curator — open around the clock and free                                                           |
| G   | `park-cafe`        | venue, selected          | A Place that closes inside a Territory that never does; a Venue a Curator has selected, so it can be a stop                                                                    |
| H   | `viewpoint`        | nature                   | States no hours, inside a Territory whose hours are known                                                                                                                      |
| I   | `market-square`    | sight                    | A Territory that **overlaps** another: its corner reaches into the park. It has two Entrances and no Access Rules                                                              |
| J   | `fountain`         | sight                    | Inside both the square and the park: its parent is the smaller, the square                                                                                                     |
| K   | `covered-market`   | market                   | Hours with a rule for public holidays (`PH off`); closed on Mondays                                                                                                            |
| L   | `town-hall`        | sight                    | A plain sight, with theme scores of its own on two themes                                                                                                                      |
| M   | `clock-tower`      | sight                    | A plain sight with no theme score: its scores fall back on kind and tags                                                                                                       |
| N   | `history-museum`   | sight, inside            | Visited inside against the default of its kind; own hours for public holidays (`PH 10:00-15:00`); a ticket                                                                     |
| O   | `memorial-plaque`  | memorial-plaque          | **A plaque**: left out of Routes unless the person asks for plaques (`PLC-5`)                                                                                                  |
| P   | `war-memorial`     | sight                    | **A sensitive memorial**: no Story until a Curator has verified its Dossier (`KNW-14`)                                                                                         |
| Q   | `arcade-mosaic`    | sight                    | Marked manual and standing in no Territory: a stop whose Story is offered by a prompt (`OUT-3`)                                                                                |
| R   | `old-well`         | sight                    | **A Place without facts**: a local name and a point, and nothing else — no tags, no second name, no rules                                                                      |
| S   | `bakery`           | venue, selected          | A selected Venue outside every Territory, with different hours on weekends                                                                                                     |
| T   | `tavern`           | venue                    | A Venue nobody has selected — an option for a Break, never a stop — with hours that run past midnight                                                                          |
| U   | `tea-room`         | venue                    | A Venue with Access Rules that state no hours: unknown, and it is visited inside, so the warning of `RTE-13`                                                                   |
| V   | `hotel`            | lodging                  | **Lodging**: the start or the finish of a Route, never a stop; open around the clock; a parking point for cars                                                                 |
| W   | `hostel`           | lodging                  | Lodging with no Access Rules at all; its other name is transliterated                                                                                                          |
| X   | `planetarium`      | entertainment            | Hours a source wrote in words, which the parser cannot read: unknown, never guessed                                                                                            |
| Y   | `cinema`           | entertainment-by-session | Shown near a Route and not a stop                                                                                                                                              |
| Z   | `old-bridge`       | sight                    | A trigger radius set by a Curator                                                                                                                                              |
| a   | `watchtower`       | sight, inside            | **Temporarily closed**: offered only with a warning and never as an inside stop                                                                                                |
| b   | `old-bathhouse`    | sight                    | **Permanently closed**: never offered                                                                                                                                          |

Every kind the base keeps has at least one Place here, and so has every status a source can give.

## What binds whoever changes it

- **A city is data.** The names of the town and of its country are on `apps/api/fixtures/names-kept-out-of-code.json`, in both scripts; a key never carries one. Code and tests reach the town through this folder and through what `loadSeed` returns.
- **No data of a person.** The town holds records about places only, and no name of a real person.
- **Nothing real.** No name, boundary, coordinate, identifier of a source or currency of a real city or country.
- **Small and plain.** Its streets are drawn by hand around its Places: Territories are rectangles, Places stand at least thirty metres apart and well clear of every boundary, so that no parent rests on a tie.
