# 0009. Travel times: our own pedestrian graph now, Valhalla for bicycle and car in S4

| | |
|---|---|
| **Status** | Accepted — confirmed by the product owner on 22 November 2026 |
| **Amended** | 23 November 2026, confirmed by the owner — a sparse matrix loaded per city; a coarse start cell; city data built independently of Preparation. See [what changed](README.md#changes-after-the-independent-review) |
| **Amended** | 24 November 2026, confirmed by the owner — after the measurements of Minsk: a city version is built per city; the graph is cut wider than the city's boundary. See [what changed](README.md#changes-after-the-measurements-of-minsk) |
| **Amended** | 30 November 2026, after the owner's decision that the street network leaves the Route Pack until S4: the server supplies the walking line of each leg, the Pack keeps the travel times, and a leg from the person's position is estimated on the device. The decision is the owner's; the rule that follows from it is the author's and waits for the owner's reading. See [what changed](README.md#changes-after-the-focus-moved-to-building-the-route) |
| **Amended** | 6 December 2026, by the owner's decision: a saved Route version carries its own travel times and a few spare Places, so that editing is computed on the device and in the browser; point 5. See [what changed](README.md#changes-of-6-december-2026) |
| **Fork** | #4 "Travel times and routing" ([PRODUCT-SPEC §10.2](../PRODUCT-SPEC.md#102-decision-forks)) |
| **Requirements** | `RTE-4`, `RTE-18`, `RTE-19`, `OUT-9…12`, `OUT-14`, `OUT-23`, `PRF-3`, `PRF-4`, `NFR-2`, `NFR-3`, `NFR-4`, `NFR-34`, `NFR-37` |

## Context

- The planner needs walking times between 30–150 candidates and from arbitrary points — the person's position, a point picked on the map, a Custom Place (`RTE-4`, `EDT-2`, `EDT-5`).
- On the device, without a network, the app must replan from where the person stands (`OUT-9…11`) and, from S4, show the way back to the Route (`OUT-12`); the Route Pack carries "the local network of streets" for that from S4 (`OUT-23`).
- Times must be the same for the same data (`NFR-2`), and no always-on service may sit behind the 3-second budget (`NFR-4`, `NFR-34`).
- Bicycle and car arrive in S4 but must be in the interfaces from S1 (`NFR-37`).

### Facts (22 November 2026)

| Fact | Source |
|---|---|
| Valhalla (MIT) routes pedestrians, bicycles and cars, computes many-to-many matrices and has an official container image. It has no official mobile build; a third-party one exists, of unpublished size. | [Valhalla](https://github.com/valhalla/valhalla), [valhalla-mobile](https://github.com/Rallista/valhalla-mobile) |
| The open-source edition of GraphHopper has no matrix interface; its offline use on Android is no longer supported. | [GraphHopper](https://github.com/graphhopper/graphhopper) |
| No engine documents that repeated runs give identical times; memory, start-up time and matrix latency on the Belarus extract are unpublished. | absence of documentation |

## Options considered

| Option | For | Against |
|---|---|---|
| **A. Our own compact pedestrian graph, shared routing code; Valhalla in S4** | One source of walking times on server and device; no service on the request path; reproducible; the graph in the Route Pack is a cut of the same graph | We own the rules of walkability; less refined than a mature engine |
| **B. Valhalla from S1** | Mature costing for all three modes at once | A service behind every Route request (cold start against `NFR-4`); the device still needs its own graph, so two different sources of travel time — or a third-party mobile build |
| **C. A hosted routing service** | Nothing to run | An external dependency on every request; data version not pinned (`NFR-2`); fails `NFR-11` when the provider is down |

On S1–S3 no requirement fails without a routing engine. On S4, `RTE-18` fails without one.

## Decision

Option A.

1. **Two ports with the Travel Mode as a parameter from S1** (`NFR-37`): travel times (pairs and matrices) and paths (geometry of a leg).
2. **On foot,** a compact pedestrian graph per city is built from OpenStreetMap when city data is built and is versioned with it. Costs are integers. Edges carry the attributes the planner needs — stairs for the corresponding Dealbreaker (`PRF-3`); pace scales time (`PRF-4`).
3. **The `routing` package** — shared TypeScript — computes shortest paths on that graph. It runs on the server and on the device.
4. **Times between Places** are computed in advance with the same code and stored with the city data as a sparse matrix: pairs farther apart than a walking cut-off are left out. Times from arbitrary points are computed on demand in the API process, without a separate service. City data is loaded per city, when first needed.
5. **A Route Pack** contains the matrix of travel times among the Route's Places and its spare Places — complete over them: a pair that the city's sparse matrix leaves out is computed when the Pack is built, so that any order of them can be timed — with their coordinates beside it for the map, and from S4 a cut of the same graph around them (`OUT-23`). A saved Route version also carries the travel times among its stops and a few spare Places, so that remove, move, pin and replace with similar are computed on the device and in the browser, also without a network, while adding from the map, the Custom Place and rebuilding around pinned Places ask the server (the owner's decision of 6 December 2026). Replanning on the device therefore uses exactly the server's times, and from S4 returning to the Route follows exactly the server's rules. Until S4 the device computes no path: the server computes the walking line of every leg with the paths port and stores it with the Route (`RTE-19`), and a leg between two Places that replanning created without a network is drawn straight until the server supplies its line. The server learns of such a leg from the replanned Route version, which names Places and holds no position.
6. **In S4,** Valhalla supplies times and paths for bicycle and car behind the same ports, starting as a batch step in the city-data build; walking inside Territories stays on our graph. Whether S4 also needs Valhalla as a service at request time is decided in S4.
7. **Accuracy** is checked two ways: against Valhalla's pedestrian times on a sample, offline, in tests; and against real Outings for `NFR-3`.
8. **A start or finish taken from the person's position** reaches the server as a coarse cell (invariant 8 of §3.6); the server routes from the centre of the cell, and the device corrects the first and last leg — on its own graph from S4, and by the estimate of point 11 until then.
9. **City data does not wait for Preparation.** A city version — Places, graph, matrix, map — is built per city from the OpenStreetMap extract of the country; a city is an area defined as data (`PLC-8`). Dossiers and Stories arrive later and independently. This is what lets a Route be built at once in an unprepared city (`RTE-17`).
10. **The graph is cut wider than the city.** Places are taken inside the city's boundary; the graph is cut with a margin around it, wide enough that every part of the city stays connected. Cut at the boundary, Minsk's two exclaves lose the roads that join them to the city, and 32 routable Places reach nothing. The margin is data of the city. A graph of the whole country is not built: it would be 155 MB against 11.4 MB for Minsk, and a search over it about fourteen times slower by proportion.
11. **Until S4, a leg that starts at the person's position during an Outing is estimated on the device without a graph.** The device takes the stop or spare Place of the Route Pack nearest to the position; the time of the leg to any Place is the stored travel time from that nearest one, plus the straight distance from the position to that nearest one walked at the person's pace with a fixed detour factor. This is integer arithmetic over coordinates and therefore lives outside `routing`. The resulting Route version is marked as holding an estimated leg, and the verifier checks it like any other. The estimate is never sent anywhere to be corrected: the position stays on the device (invariant 8, `NFR-14`), the leg is walked long before a correction could matter, and from S4 the device routes it on its own graph. On the map such a leg is a straight segment from the position. The detour factor is a starting value, calibrated with `NFR-3`.

## Consequences

- Walkability rules (which ways can be walked, how a wide street is crossed) are ours to maintain; their errors surface as deviations in `NFR-3` and are calibrated on real Outings in Minsk.
- The city graph is held in memory by API instances; its size sets a floor on instance memory.

## Not verified

- How far the estimate of point 11 is from the routed time, and whether `NFR-3` holds with it; measured in the field protocol of [ADR-0027](0027-testing-strategy.md).
- Size of a Route Pack cut of the graph (needed from S4), and the time of a search on a cloud instance. Measured on the developer's machine ([research report 06](../research/06-minsk-city-data.md)): the graph of Minsk is 11.4 MB, 5.4 MB compressed; a search from one point to every node of the city takes 74–86 ms, and 3–5 ms with a 3 km cut-off.
- Everything about Valhalla's footprint on the Belarus extract — deferred to S4 with the decision in point 6.
