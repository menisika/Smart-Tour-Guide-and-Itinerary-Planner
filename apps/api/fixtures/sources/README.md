# The Sources of the fixed town

The fixed town (`../small-fixed-city`) reaches no network, so its Sources are their doubles: what each Source would answer for the town, written by hand as data in the Source's own format. The connectors of `src/modules/places/internal/sources` are tested on them, and the job `fixed-city` gathers the town's map from them in the local environment.

| Path                                    | Holds                                                                                                                                                                              | Since   |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| `fixed-town-extract/city.json`          | The town's city file, as a city made from an extract has one: the dated extract its map Source names, its languages and its areas                                                  | S1.1-10 |
| `fixed-town-extract/places.osm.json`    | The town's Places and areas drawn as objects of the map; with the streets of `../small-fixed-city/streets` they are the town's extract                                             | S1.1-10 |
| `fixed-town-extract/expected-seed.json` | The seed the reader of extracts must make of that extract                                                                                                                          | S1.1-10 |
| `fixed-town-extract/fixed-town.osm.pbf` | That extract as the file a Source publishes, written from the elements and compared with them byte for byte by `fixed-town-extract.test.ts`                                        | S1.3-03 |
| `fixed-town-extract/variants.json`      | Four changes of the extract — a lifecycle prefix, hours that say "closed", a deleted object, a café with other hours — for the status rules and the map Freshness Check of S1.3-07 | S1.3-03 |
| `wikidata/`                             | The answers of the query service and of `wbgetentities` for the town's invented items; its README says what each item is there for                                                 | S1.3-03 |
| `recordings.json`                       | The index the Source doubles answer from in the local environment: the extract and its MD5 at the addresses of the town's city file. Any other address is answered 404             | S1.3-03 |

After a change of the town's elements, write the extract again and commit it:

```bash
UPDATE_FIXED_TOWN_EXTRACT=1 pnpm vitest run fixed-town-extract
```
