# The streets of the small fixed city

`streets.osm.json` is the map extract the pedestrian graph of the town is built from (`src/modules/places/internal/city-build/graph`). The town is invented, so its streets are too: they are drawn by hand, as data, in the OpenStreetMap JSON format — `elements` that are nodes with a latitude and a longitude and ways that name their nodes and carry tags. Relations, and whatever else a real extract says, are passed over by the reader.

Like the Places, every node stands on a whole step of 0.0001° from longitude 2.000, latitude 1.000. The sketch shows the streets with the letters the [README above](../README.md) gives the Places; a character is two steps wide and three high, and the Territories of that README are left out. `streets.osm.json` decides, not the sketch.

```
                          |
                          |                                         North Road, on into the countryside
                          |
                          |
                          |
  .............................................................
  .                       |                                   .
  .                       |                                   .
  .                       |                                   .
  .                       |                                   .
  .                       |                                   .
  .                       |~~~~~~~~~~~~~~~~~~~~~~~~~~H        .     ~ a cycleway shared with walkers
  .               C       |                    |   ///        .
  .        B      D       |                    |  //          .
  .        |      |       |                    |///           .
  .        ---|-----------|                    F/             .
  .           |           |                  ///              .
  .           A           |                 //                .
  .       E---|           |               /G/                 .
  .           |           |             ///\\                 .
  .           |           |           ///   \                 .
  .    --------------------         //J      |                .     Garden Road
  .           |     :     |       ///        |                .
  .           |     U   O |    |--I          |    W           .     : a private lane
  .           |     :     |L   | K\\         |                .
  .           |     ---------S---------------------           .     Market Street
  .           |       N   |    %%            |                .     % a cycleway for bicycles alone
  .         ----------------M----------------P                .     Mill Street
  .           |  R        |     Q            |                .
  .           |           |     |            |      X         .
  .           ----------V---------------Y------------         .     South Street
==============s=================+================================   = the wide road: + a crossing, s stairs and an underpass
  .          b|-----------------|-T                           .     Riverside Path
  .                             |             a               .
  .                             Z             |               .     the Old Bridge
  .                             |             |            // .
  .                             |             |           //  .     an island of two nodes
  .                             |             |               .
  .............................................................     . the boundary of the city
                                |             |
                                |             |
                                |--------------                     Tower Track

```

## What each street is there for

A test that needs a case takes the street that is here for it, and finds it by what the extract says of it — `highway=trunk`, `access=private` — never by its identifier or its name. A street is changed or added only together with this table and `fixed-town-network.test.ts`.

| Way                                  | Tags                                                 | Here for                                                                                                                                                                                          |
| ------------------------------------ | ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ring Road                            | `highway=trunk`, no sidewalk                         | **The wide road**: it is not walked. It runs through the town from outside to outside and parts the south from the rest                                                                           |
| the crossing over it                 | `footway=crossing`                                   | The one place where the wide road is crossed on the level: the crossing shares a node with the road, and that node alone is in the graph                                                          |
| the underpass                        | `highway=steps` at both ends, `tunnel=yes`           | **The stairway**: the short way under the wide road in the west. Without stairs the walk goes round by the crossing, so the old bathhouse has two different times to the Places north of the road |
| Eastern Bypass                       | `highway=motorway`                                   | Never walked, whatever it says                                                                                                                                                                    |
| the lane behind the tea room         | `highway=service`, `access=private`                  | A short cut that is closed: the walk from Market Street to Garden Road goes round by Long Avenue                                                                                                  |
| the cycleway by the arcade           | `highway=cycleway`                                   | For bicycles alone: no walk from the arcade to the market along it                                                                                                                                |
| the cycleway through the park        | `highway=cycleway`, `foot=designated`                | Shared with people on foot: walked                                                                                                                                                                |
| Tower Track                          | `highway=track`                                      | **The margin**: it leaves the city's boundary by 89 m, inside the margin of 200 m stored on the city, and is the only way to the watchtower. Cut at the boundary, the watchtower reaches nothing  |
| North Road                           | `highway=unclassified`                               | **The cut**: it runs on into the countryside, and the graph keeps it as far as the margin goes — 111 m beyond the boundary — and no farther                                                       |
| the path in the south-east           | `highway=footway`                                    | **An island**: two nodes joined to nothing else, which the graph leaves out                                                                                                                       |
| the paths of the garden and the park | `highway=footway`, `path`                            | A walk to every Place inside a Territory, through its Entrances where it has them                                                                                                                 |
| the streets of the old town          | `residential`, `pedestrian`, `tertiary`, `secondary` | The grid the rest hangs on: carriageways without a ban are walked, as footways are                                                                                                                |
| a tree and a bench                   | nodes with tags, on no way                           | What a real extract is full of and a graph has no use for                                                                                                                                         |

Most Places stand a few steps off a node rather than on one, as Places do in a real city: the build joins each to its nearest node by the straight walk between them.

## What binds whoever changes it

Everything that binds the [seed](../README.md#what-binds-whoever-changes-it) binds the streets: nothing real, no data of a person — a real extract names who drew each object, and this one names nobody — and names that name nothing.
