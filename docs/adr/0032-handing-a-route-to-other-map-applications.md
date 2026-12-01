# 0032. Handing a Route to other map applications: links and files, built from the stops alone

| | |
|---|---|
| **Status** | Accepted — the decision was confirmed by the product owner on 30 November 2026 (links to Yandex Maps, Google Maps and Apple Maps, files in GPX and KML, only the stops leave the product). The text of this record was written after it and is the owner's to correct |
| **Origin** | Not one of the 22 forks. The owner's decision of 30 November 2026: directions between Places are left to the map application a person already uses. See [what changed](README.md#changes-after-the-focus-moved-to-building-the-route) |
| **Requirements** | `EDT-9`, `EDT-7`, `RTE-19`, `NFR-14`, `NFR-19`, `NFR-23` |

## Context

- The product's first job is to build a walk and show it on a map (specification §7). Turn-by-turn directions are done better by the map applications people already have, so a Route must reach them (`EDT-9`).
- A Route is an ordered list of 5–20 stops (§10.3). The other application needs their order and their positions, and nothing else.
- Exact coordinates of a person never leave the device (`NFR-14`, invariant 8). A Route's start or finish may have been taken from the person's position.
- Places and their coordinates come from OpenStreetMap under ODbL ([ADR-0011](0011-sources-openstreetmap-wikidata-wikipedia-commons.md)); attribution is an engineering requirement (`NFR-19`).
- No provider may become a dependency that cannot be replaced (`NFR-23`), and nothing may be added that costs money or needs an account.

### Facts (read on 30 November 2026)

| Fact | Source |
|---|---|
| A Yandex Maps web link builds a route from `rtext` — points as `latitude,longitude` separated by `~` — and `rtt`, whose value `pd` is a pedestrian route. The page gives no maximum number of points; its example has two. The `pt` parameter for placemarks takes `longitude,latitude`, the reverse order. | [Yandex Maps, web links](https://yandex.com/dev/yandex-apps-launch-maps/doc/en/concepts/yandexmaps-web) |
| The Yandex Maps applications accept `yandexmaps://maps.yandex.ru/?rtext=…&rtt=…`. Both pages describe `rtext` as the start and the end of a route and do not mention points in between. | [Android](https://yandex.com/dev/yandex-apps-launch-maps/doc/en/concepts/yandexmaps-android-app), [iOS](https://yandex.com/dev/yandex-apps-launch-maps/doc/en/concepts/yandexmaps-ios-app) |
| A Google Maps link `https://www.google.com/maps/dir/?api=1` takes `origin`, `destination`, `waypoints` separated by `\|`, and `travelmode=walking`. "Up to three waypoints supported on mobile browsers, and a maximum of nine waypoints supported otherwise." A link is at most 2 048 characters. The origin and the destination are optional. | [Google Maps URLs](https://developers.google.com/maps/documentation/urls/get-started) |
| Yandex's Map Constructor imports KML, GPX and GeoJSON files into a new map. | [Map Constructor, importing](https://yandex.com/maps-api/docs/constructor/concept/markers_5.html) |
| Apple's page on map links could not be read by the tools of this session: its text is drawn by a script. | — |

## Options considered

| Option | For | Against |
|---|---|---|
| **A. Links for the common applications, plus files in open formats, built from the stops by shared code** | No account, no cost, no server; works from the app, the web and the Route Page; a file reaches every application that has no link format | Each application limits how many stops a link holds; the limits are theirs and can change |
| **B. Files only** | One mechanism, no provider-specific code | Importing a file is several steps on a phone, and Yandex Maps, the application the owner named, documents it only for a separate web tool |
| **C. A map provider's kit inside the app, for directions of our own** | Directions without leaving the app | Excluded by [ADR-0008](0008-maps-openstreetmap-pmtiles-and-maplibre.md): their terms and prices; and it is the work the owner set aside |

## Decision

Option A.

1. **What is handed over is the stops of one Route version, in order**: for each stop its name in the person's language and the coordinates of the Place — of its Entrance where it is a Territory. A Custom Place is a stop like any other. A Break is handed over only when a Venue was chosen for it.
2. **A point taken from the person's position is never handed over.** When the start or the finish of the Route came from the position, it is left out, and so is the leg of the walking line that touches it. Where a target lets a link leave its starting point empty, the link does, and the other application starts from where the person is — it knows that itself. Where a target needs a starting point, the link starts at the first Place. A point the person picked on the map is Route data and is handed over.
3. **Three link targets**, each a small pure function behind one interface: Yandex Maps (`rtext` with `rtt=pd`), Google Maps (the directions link with `travelmode=walking`) and Apple Maps. The travel mode of the link follows the Travel Mode of the Route. Adding or removing a target touches nothing else (`NFR-23`).
4. **Each target states how many stops one link holds**, its starting and its final point counted. Where the documentation gives different numbers for the application and for a browser on a phone, and a link cannot tell which will open, the smaller number is used. A Route with more is handed over in consecutive parts, each beginning at the stop where the previous one ended, and the person is told so before the first link opens. A stop is never dropped silently. The numbers are data of the target: for Google Maps three waypoints between the two ends, the documented number for a browser on a phone; for Yandex Maps and Apple Maps they are set by the check below.
5. **Two file formats**: GPX 1.1 — the stops as waypoints and as one route, and the walking line of `RTE-19` as a track, without a leg that begins or ends at a point taken from the person's position — and KML with the same content. A file carries the name of the Route, the address of its Route Page, and the attribution to OpenStreetMap. It carries no Story text and nothing about the person.
6. **The code is shared TypeScript** used by the app, the public web and the Route Page, with no call to our server and none to the provider: a link is opened by the operating system, a file is passed to the system's share sheet or downloaded by the browser. It lives outside `planner`, `verifier` and `routing`, because it reads coordinates.
7. **The Route in the other application is a copy.** Nothing comes back from it: a Visit is still recorded by our own triggers, and an edit made there does not change the Route.

## Consequences

- Handing a Route over works without a network and for a Guest, from the first version that can show a Route.
- The line the other application draws and the time it states are its own, and may differ from ours; the Route screen says so once.
- If the check shows that Yandex Maps takes only a start and an end, a Route reaches it leg by leg or as a file. Whether that is good enough for scenario SC-10 is then the owner's decision.
- A change in a provider's link format breaks one function and its test, and the file formats still work.
- The Route Page gains the same actions, so a person who received a link to a Route can open it in their map application without installing anything.

## Not verified

- **How many points a Yandex Maps link accepts**, on the web and when the link opens in the application on Android and on an iPhone, and whether the application opens at all from a web link. The documentation gives no number. A check on both phones sets the number of point 4. The number is data of the target, so the screens are built with a starting value and the check changes data, not code.
- **The format of an Apple Maps link** and whether it takes stops in between.
- **Whether any of the three applications opens a GPX or KML file** passed to it by the share sheet of each phone.
- **That the three links open from a network in Belarus**; it joins the reachability check of [ADR-0001](0001-cloud-google-cloud-and-firebase.md).
- **Whether handing coordinates of Places over is an extract the share-alike terms of ODbL attach to.** Attribution is kept; the interpretation is deferred with §9.3 of the specification, as in [ADR-0011](0011-sources-openstreetmap-wikidata-wikipedia-commons.md).
