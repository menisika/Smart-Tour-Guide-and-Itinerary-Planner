# A test area of the map

The map component is proven on real tiles: a small piece of a published Protomaps build — OpenStreetMap data in the schema the approved styles are written for (ADR-0008, point 1) — with streets, buildings, and names in more than one script. The fixed town of the API has streets and no more, so it cannot show that a name is written in the person's language where the data has it and in the local one otherwise (`I18N-2`).

`cut.mjs` cuts such a piece. **The area is a parameter**: the script names no place, and neither does any test. Which piece of the world the fixture holds is written in the record beside it, which is data.

```bash
node apps/mobile/scripts/map-test-area/cut.mjs \
  --bbox <west,south,east,north> \
  --source https://build.protomaps.com/<date>.pmtiles \
  [--put]
```

- `--bbox` — the area in degrees, at most 0.03° a side, so that a fixture stays small.
- `--source` — the archive to cut from, an address or a path; `CITY_MAP_SOURCE` when it is not given. The published builds are described at <https://docs.protomaps.com/basemaps/downloads>; each is kept for about a week. Cutting reads only the tiles of the area, by range requests: a few hundred kilobytes for a few streets.
- `--minzoom`, `--maxzoom` — 14 and 15 unless given: the two deepest zooms of a build, which is where the names of streets are drawn.
- `--out` — the file to write; `fixture/test-area.pmtiles` unless given.
- `--put [key]` — also put the cut into the public bucket of the local environment (`pnpm up`), under `map-test-area/test-area.pmtiles` unless a key is given, and print its address.

The tool is `pmtiles`, named by `PMTILES_BIN` or found on the path — the same tool, at the same version, that the image carries for cutting a city's map (`Dockerfile`).

## What is here

| File                        | Holds                                                                                              |
| --------------------------- | -------------------------------------------------------------------------------------------------- |
| `cut.mjs`                   | The script.                                                                                        |
| `area.mjs`                  | What it is asked for and what it asks of the tool, as functions; `src/map/map-test-area.test.ts`.  |
| `fixture/test-area.pmtiles` | The committed test area: a few streets at zooms 14 and 15, about 250 kB.                           |
| `fixture/test-area.json`    | Its record: the bounds, the zooms, the build it was cut from, and whom its data is to be credited. |

The tiles are OpenStreetMap data under the Open Database License; the record carries the credit, and the map shows it.

## Who reads the fixture

`src/map/map.browser.test.tsx` draws it in a real browser with the approved style, in the three themes and two languages, with a Route on top. Without settings the archive is served by the server of the tests; with `VITE_MAP_TEST_ARCHIVE` set to the address `--put` printed, it is read from the local object store by range requests — the way a city's map is read.

To change the area, cut another and commit both files. A test area needs streets whose names exist in two scripts, or the test of the names has nothing to tell apart.
