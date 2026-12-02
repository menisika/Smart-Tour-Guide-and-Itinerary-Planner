# The map archives of the small fixed city

The base map of a city is cut from one archive of vector tiles — a published Protomaps build, or what Planetiler generates (ADR-0008, point 1) — and which archive is one configuration value. For the [small fixed city](../small-fixed-city/README.md) the source is an archive in this folder, so that its version is built with no network and the map behind its Routes is not blank.

The town is invented, so its map is too. Each archive here is drawn from the town's hand-drawn [streets](../small-fixed-city/streets/README.md) and from nothing else.

## What is here

| File                               | Holds                                                                                       | Here for                                                                                                                      |
| ---------------------------------- | ------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `small-fixed-city.pmtiles`         | The streets of the town with about two kilometres of bare land on every side, zooms 0 to 15 | **The source of the fixed town's map**: the job that builds the town cuts its boundary and margin out of it                   |
| `small-fixed-city.zoom-14.pmtiles` | The same, drawn one zoom less deep                                                          | **Another source of the same map**: pointing the configuration at it gives another archive in the bucket, and no code changes |

Both are PMTiles files, version 3, shaped like a published build as far as a cut can tell: the tiles lie in the order of their numbers, and the directory, the metadata and every tile are in gzip. The bare land around the town is what a cut to the town leaves behind — a test that the cut cuts needs something to drop.

## What the tiles hold

Vector tiles in the Protomaps basemap schema, as far as a town of streets goes, so that the map style of `design/system/map` draws a fixture as it draws a real build.

| Layer   | Features                                                      | Attributes                                                                                                           |
| ------- | ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `earth` | One polygon: the land the archive covers                      | `kind=earth`                                                                                                         |
| `roads` | One line for each way of the extract that has a `highway` tag | `kind`, `kind_detail` (the `highway` value), `name` when the way has one, `is_tunnel` and `is_bridge` when it is one |

`kind` is `highway` for a motorway or a trunk road, `major_road` for a primary, secondary or tertiary one, `minor_road` for a residential, unclassified or service one, and `path` for everything a person walks or cycles apart from cars — footways, steps, pedestrian streets, tracks, cycleways. A wider road is in the tiles from an earlier zoom: 6, 9, 12 and 13.

Every way is drawn, walked or not: a map shows the motorway that the pedestrian graph leaves out. There is no water, no building and no label of a Place — the Places are the product's own layer, above the base map.

The metadata of each archive credits its data as "Drawn by hand: the streets of an invented town", and a cut keeps it; that is the attribution the version of the fixed town carries. A real build credits OpenStreetMap there, and so does its cut.

## How they are made

They are not edited. `src/modules/places/internal/city-build/map/testing/drawn-map.ts` draws an archive from a street extract, `testing/fixture-archives.ts` says what each archive of this folder is drawn with, and `fixture-archives.test.ts` draws both again on every run of `pnpm test` and compares them byte for byte — the same bytes on every machine, because nothing in them is packed by a packer or stamped with a time.

After a change of the streets, or of how an archive is drawn, write them again and commit them with the change:

```bash
UPDATE_MAP_ARCHIVES=1 pnpm vitest run --project api fixture-archives
```

A new version of the town then follows by itself: the map is one of the blobs its identifier is made of.

## What binds whoever changes them

Everything that binds the [seed](../small-fixed-city/README.md#what-binds-whoever-changes-it) and the streets binds these: nothing real, no data of a person, names that name nothing. An archive of a real place does not belong here — it is cut from a published build when its city is built, never committed.
