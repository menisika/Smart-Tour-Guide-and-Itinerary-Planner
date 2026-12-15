# The show

How to show Promenade to an audience on the real city (S1.11-01). The environment is the compose project `promenade-show`, the home of the real data ([development guide, "The show's environment"](development.md#the-shows-environment)); the script of the show, step by step, is completed with the parts it shows (S1.11-01, part 8).

## Before the show

1. On the machine of the show, from the repository:

   ```bash
   pnpm show:up
   ```

   The first run fetches the extract of the country and the Sources of the city's popularity, makes the city, publishes it and prepares its demo area — about twenty minutes, most of them downloads. Every later run downloads nothing new and changes nothing, and takes a minute or two for the build of the image.

2. Take a backup, the data's only copy:

   ```bash
   pnpm show:backup
   ```

## The addresses

| What                                         | Where                                           |
| -------------------------------------------- | ----------------------------------------------- |
| The application and the public web           | http://localhost:8380                           |
| The interface of the Authentication emulator | http://localhost:4300                           |
| The object store (S3 interface)              | http://localhost:8733                           |
| Postgres                                     | `localhost:5733`, user and password `promenade` |
| The mail catcher                             | http://localhost:8325                           |

## What is shown

- **The real city**, published from the extract of its country, with its Key Places chosen by popularity.
- **The demo area** of its centre (`apps/api/data/demo-areas`), whose Places carry their photographs from Wikimedia Commons: on the Routes offered, on a saved Route, on its Route Page — each with its author and licence one tap away behind the camera, under the list of stops.
- **The Place and its Story** (`/place/<id>`, opened from any stop's name): the photograph with its author and licence, the Story in Russian or English written by a model from the Place's Dossier alone, a footnote after each factual sentence — a tap on the sentence shows its source, revision and licence —, and the note that it was written automatically and is not yet verified.
- **The voice**: the player above the Story speaks it in a free local voice (Piper: `ru_RU-dmitri-medium`, `en_GB-alba-medium`); the sentence that speaks is marked in the text; pause, back ten seconds, speed.
- **The Party** (the Routes tab, "With friends"): an Organizer invites friends by a link; each answers in a browser with no account; the options are planned for the whole Party, say what is in each for whom, and are voted on; the Organizer's choice becomes a saved Route.

## The script

About ten minutes, on a laptop with the browser at 1280 px, the language switched as the audience speaks.

1. **The city.** Open http://localhost:8380. Ask for a walk from Independence Square, two hours, tomorrow at ten, with history and architecture liked. Two or three Routes come back on the map, each stop with its photograph and a one-line reason ("why it is here"). Point at the walking lines: they are computed on the server from the city's own street network.
2. **A Place.** Tap the name of a stop in the Upper Town (the Town Hall, the Holy Spirit Cathedral, the Trinity Suburb). The Place opens with its photograph and its Story. Tap a sentence: its source, revision and licence. "Nothing here is invented: a sentence without a fact is thrown away before anyone sees it."
3. **The voice.** Press "Listen": the Story is spoken, and the sentence spoken is marked. Change the speed; go back ten seconds. Switch the language to the other one and listen again.
4. **Keep and hand over.** Back on the Routes, save one. Open it in Yandex, Google or Apple Maps, or as GPX; share its Route Page and open the link in a private window: it works with no account.
5. **The Party.** In the Routes tab, "With friends" → "Invite friends": pick a meeting point and a time. Copy the Invitation link and open it in two other browser windows (or on phones, below); answer as two friends with different likes and one Dealbreaker. As the Organizer, plan the options: each says what is in it for whom; vote from the friends' windows; choose — the Route is saved.
6. **The base behind it** (optional): the console of the Curator, `pnpm --filter @promenade/console dev` with `PROMENADE_API_ORIGIN=http://localhost:8380`, signed in at the emulator.

## A phone on the same network

The show is reached from a phone on the same Wi-Fi through `compose.lan.yaml` ([development guide](development.md)): add `-f compose.lan.yaml` to the show's compose command, and open `http://<the laptop's address>:8380` on the phone. The Invitation link is made on the address the page was opened on, so open the Organizer's page by that address too.

## What is not in this build

The guided Outing on the walk (the `walk` screen with Stories starting on arrival), the Wish written in free text, and the Catalog are not part of this build; they stay in the plan (S1.11-01 parts 5, 7; S1.6, S1.4-09, S3.1).
