# The files of the map that ship with the application

Only the tiles of a city come over the network, from the public bucket (ADR-0008, point 3). Everything else the map is drawn with is a file of the application: the style, which is code generated from the design system (`design/system/map`), and what lies here.

| Folder    | Holds                                                                                                                                                                                                                                                                         |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `glyphs/` | The letters of the names on the map, as MapLibre reads them: one folder for each face a layer of the approved styles writes with, one file for each range of 256 characters. Basic Latin with Latin-1, extended Latin, Cyrillic with its supplement, and general punctuation. |

There is no sprite sheet: the approved styles draw no icon, and the marks on the map — the stops, the person — are components of the design system. A sprite sheet would lie here beside the glyphs.

## Where they come from

The glyph ranges are those of the design system, `design/assets/glyphs`, byte for byte — a test compares them (`src/map/map-style.test.ts`). The face is Noto Sans, under the SIL Open Font License 1.1; `OFL.txt` goes wherever its ranges go. To add a face or a range, add it to the design system first and copy it here.

## How they reach a build

`src/map/shipping/map-files.json` names the folder and the files once; the application and the two tools below read it.

- **The web.** `src/map/shipping/copy-web-files.mjs` copies the glyphs — and the worker of MapLibre GL JS, from the package — into `public/map-files`, the folder of static files that Expo's development server and the web export both serve as it is. The map asks for `/map-files/glyphs/{fontstack}/{range}.pbf`.
- **The phone.** The config plugin `src/map/shipping/with-map-files.cjs` copies the glyphs into the assets of the Android project and the resources of the iOS project when `expo prebuild` generates them. The map asks for `asset://map-files/glyphs/{fontstack}/{range}.pbf`. After a change here the native shell is built again: the JavaScript alone does not carry these files.
