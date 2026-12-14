# The Sources of the fixed town

The fixed town (`../small-fixed-city`) reaches no network, so its Sources are their doubles: what each Source would answer for the town, written by hand as data in the Source's own format. The reader of extracts and the connectors of `src/modules/places/internal/sources` are tested on these, which hold cases of their own — a ground the public may not enter, a building put to work, a repeat, a café out of town. The town as the job `fixed-city` gathers it, every Place of its seed as a record of its Sources, is in `../small-fixed-city/sources` (S1.3-04).

| Path                                    | Holds                                                                                                                                                                                                   | Since   |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| `fixed-town-extract/city.json`          | The town's city file, as a city made from an extract has one: the dated extract its map Source names, its languages and its areas                                                                       | S1.1-10 |
| `fixed-town-extract/places.osm.json`    | The town's Places and areas drawn as objects of the map; with the streets of `../small-fixed-city/streets` they are the town's extract                                                                  | S1.1-10 |
| `fixed-town-extract/expected-seed.json` | The seed the reader of extracts must make of that extract                                                                                                                                               | S1.1-10 |
| `fixed-town-extract/fixed-town.osm.pbf` | That extract as the file a Source publishes, written from the elements and compared with them byte for byte by `fixed-town-extract.test.ts`                                                             | S1.3-03 |
| `fixed-town-extract/variants.json`      | Four changes of the extract — a lifecycle prefix, hours that say "closed", a deleted object, a café with other hours — for the status rules and the map Freshness Check of S1.3-07                      | S1.3-03 |
| `wikidata/`                             | The answers of the query service and of `wbgetentities` for the town's invented items; its README says what each item is there for                                                                      | S1.3-03 |
| `freshness/town-changes.json`           | A later extract of the town the job `fixed-city` gathers (`../small-fixed-city/sources/town.osm.json`): one café's other hours, one deletion, one lifecycle prefix — what the map Freshness Check reads | S1.3-07 |
| `freshness/expected-records.json`       | The change records the map Freshness Check writes when it reads those changes, and what the routing table of ADR-0031, point 11 makes of each                                                           | S1.3-07 |

After a change of the town's elements, write the extract again and commit it:

```bash
UPDATE_FIXED_TOWN_EXTRACT=1 pnpm vitest run fixed-town-extract
```
