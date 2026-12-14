---
name: build-screen
description: Building or changing a screen, component or state of the Promenade app (apps/mobile, the public web, the console) so that it meets docs/ui-rules.md and its approved drawing the first time. Use whenever a step draws or edits anything a person sees — a screen, a sheet, a control, a map layer, a text on a screen, a state of loading, empty, error or offline.
---

# Build a screen right the first time

You follow this when a task draws or changes anything a person sees. No reviewer follows a step: the front review at the gate that closes the stage (the `ui-review` skill) is the only one, and the misses below are what reviewers found before; each cost a round. Build so that none is left to find. The skill has three parts: read, build against the checklist, check yourself before you return.

## 1. Read before you build

- `docs/ui-rules.md` in full.
- The approved image of each screen under `design/approved/` (index: `design/approved/README.md`), at the system you build for. Where a rule asks for more than the image shows — a sign, a state — build the rule and say so in your report.
- Sections 2 and 3 of `design/brief.md`: the feel, and the "never" list.
- The design system's part for what you build (`design/system/parts/`, `design/system/README.md`) and its counterpart in `apps/mobile/src/ui/**`. Use the component that exists, and extend it where it lacks something; in a half of a step, a component outside your half's files is a change you report to the session.
- Tokens only (`design/system/tokens.json`, `apps/mobile/src/ui/tokens.generated.ts`): colour, type role, space, radius, size, motion. No literal value.
- Signs only from `design/system/icons.js` (`pnpm design:build` generates `icons.generated.ts`; never edit it by hand).
- The words of the screen in `packages/i18n` (both languages), beside the existing ones: search the catalogue for the thing before you name it.

Done when you can say which approved image, which components and which tokens each part of your screen uses.

## 2. The checklist

Each line is a miss that was found and corrected. Hold the screen to all of them while you build, not afterwards.

### Signs and icons

- Every row of a choice — an interest, a dealbreaker, an option of a sheet, a switch — carries the standard sign of what it is, with its words beside it (rules 1.1, 1.3). Sheet rows that act get the sign of the act: locate for "My position" and "Near me", a map for "Choose on the map".
- Each sign has the meaning the platform's own applications give it (1.2): a no-entry for a dealbreaker, not a lock; a camera for photo credits, not an (i).
- A sign that would repeat on every row of a list is left out, and one sign says what differs (1.4): not a clock on each "N min at the place", not the same kind sign under each reason.
- A sign alone is only close, back, search, share, more, play, add and the map's controls; each has the name of its action (1.3).
- A missing sign is drawn in `design/system/icons.js` (1.5), never taken from a second set at run time.

### Words and texts

- One thing, one word, in every place and in both languages (7.3): the form row, its sheet, the map label and the key name agree — Start and not Leave; "Same as the start" in the row and in the sheet; "Choose" on the map and in the sheet. A word that is also the name of a system key ("Back") is not used for another thing.
- A reason that several rows share is said once above the list; each row says only what differs from it.
- Read both languages aloud as their speakers talk. Replace calques and readings that mislead: «за границей» says "abroad", «нет» alone says "no". A count is a phrase that fits its row ("2 liked, 1 disliked"), never a bare number.
- A word for the pointer is neutral: "Choose a point on the map", not "Tap" on a desk with a mouse.
- A number and its unit are joined by a no-break space and its unit is set smaller; a time and a duration are written in one format on the whole screen ("+15 min · makes 30 min"); a duration derived from shown times is computed from the rounded times shown (3.5, 7.2).
- A message names its true cause — which end is outside the city, which condition fails — and its heading, its sentence, its advice and its buttons say the same thing. The main action is the way out the message names. A body never repeats its heading; a disabled key promises nothing.
- A day says "Today" or "Tomorrow" first and keeps the date in its note.
- The name a screen reader says for a control tells which field it changes ("Earlier start", "Less time") and, for a stepper, its value (4.1.2).
- The glossary's terms in lower case in running text of both languages (7.2); no identifier, key or code shown (7.1).

### Layout and glance

- Name, value and note differ in ink and weight, in a notice and a sheet as in a field (3.1).
- One main action (3.2), and it is the fix for the state. Where fixes are alike, the recommended one is marked (5.5).
- A panel or sheet takes the height of its content (3.4). At desk width the rest of the window holds the map or the screen's photograph, as the approved desk drawing does, not an empty ground.
- A photograph at the head of a page is a share of the page with a ceiling, laid out in CSS: no window measure in the first paint, because the server draws it as 0. It gives way to the words and the buttons on a short window and at large text. Words never sit in an inner scroll box.
- Nothing is cut at 390 px, in Russian and in English, in 12-hour and 24-hour clocks: a name does not break one letter to a line; a head of three figures shrinks or takes two lines; a row's name takes its own line when a range crowds it. Use the longest Russian word and the longest English time a value can take.
- Cards of a list put the same element in the same place on every card.
- Steppers and fields of a form share one column; a caption is a short line.
- No negative margin inside an `overflow: hidden` row; the last item is not clipped.

### Map

- Labels of the start, the finish, the stops and the legs are placed by collision, with the other labels, the stops and the route line as obstacles. A label has a halo, takes the side that is free and lies inside the part of the map in view; near an edge it flips; it keeps clear of the back key, the locate key, the attribution and a sheet's corner.
- Street names keep off the route line: the route's own layer wins a collision.
- Leg times are shown for the chosen option only, and a time that would collide is dropped.
- The marks of an option that is not chosen fade their disc, not their numeral (contrast stays at 4.5 : 1).
- The frame holds what the person needs: both ends, the city, and the point at fault.
- While a point is being picked, the old mark is dimmed or relabelled; the part outside the city is dimmed with its edge drawn, so that a person sees where picking is allowed.
- A point is picked by keyboard as by pointer: the map region takes focus with a visible ring, arrows move, Enter picks, Escape cancels (2.1.1, 5.4).
- A glass rim is the 1.25 px edge only, never a wash over the pane. Text over the map in the dark theme is measured at desk width.
- Both renderers (`MapView.tsx` and `MapView.web.tsx`) behave the same.

### Interaction and keyboard

- A sheet moves focus in when it opens, keeps it inside, closes on Escape, on its scrim and on its button, and gives focus back (5.3, WCAG 2.4.3). Every sheet with a title has a visible close cross, also at desk width.
- A row with a chevron opens something that has more than one choice; a row with one choice shows its value and no chevron.
- Picking a point has one Cancel, and Escape is Cancel. A notice about a position appears only when the person asked for it and goes once a point is chosen. A pick made from the main button carries on with what the button began.
- Every wait has a limit — the permission prompt too — says in words what it waits for and offers a way out (5.1, 5.2).
- A stepper held down repeats, faster the longer it is held; a time has the platform's own picker where one exists (`type="time"` on the web); the keys are `aria-disabled` at the bounds; the value is announced when it changes.
- The same input gets the same verdict on every path: one boundary test serves "Near me", a named city and a picked point. A request from outside every city is answered with the nearest city.
- When a screen's step changes, the page title follows it and focus goes to the new heading.
- A focus ring is never drawn over text or hidden under a bar or a sheet: pad inside the row, or offset the ring (2.4.7, 2.4.11).

### Accessibility and contrast

- Measure every text pair in every theme (light, dark, sunlight) at its worst place: the second line of a main action (use the on-accent ink), text on glass over the map, text in a faded state. A new pair goes into `pnpm lint:design`.
- Only decoration is hidden from screen readers. A walking leg, a time and a distance are read as list items ("Walk 3 minutes, 190 metres").
- At 200 % text (640 × 400): nothing cut, overlapping or out of reach — welcome, forms, sheets, notices. A sheet grows or scrolls (1.4.4).
- Targets are 44 × 44 pt, or 48 × 48 dp on Android; a name contains the visible label (2.5.3).
- The page sets `color-scheme`, so that scrollbars and system controls follow the theme.
- "Reduce motion" and "reduce transparency" are honoured by what you add.

### States

- Draw the loading, empty, error and offline states of every screen that waits for data, as carefully as the full one (5.2). An empty tab is a `StateView` with a sign, a sentence and the main action to the next step — never a line of system text.
- A state where nothing fits gives each case one cause and its first way out as the main action.
- An exhausted list says it in a live region and turns its key off.
- After a cancel, a pick or a retry the screen holds no leftover notice, label or mark of the earlier state.

### Machine-made look

- Count the tells of section 4 of the rules on each screen; the aim is none. The ones that crept in: a wash across a pane, grey text on the colour of an action, type with no voice on an unstyled screen, a screen of text where the subject has a photograph or a map (a welcome before its photograph is drawn), a reason repeated on every row.
- A stop with no photograph shows the square with the sign of its kind, never an empty grey box.
- A page drawn on the server is right before it is taken over: scheme, hero, language.

### Cross-platform

- Build the web and the phone together. A `.web.tsx` file and its native twin change in the same task and behave the same.
- iOS and the web use the glass of controls only; Android draws Material 3 surfaces and no imitated glass (5.4). Sign in with Apple is the system's button on iOS (2).
- A drag has a tap (5.6). A desk with a mouse has its Escape, its visible close and its hover; a phone has its safe areas and its thumb reach (`reach`).

## 3. Check yourself before you return

Run these on every screen and state the step built or changed. Fix each miss you find; report what you could not fix. The sun theme and text at 200 % are looked at by the front review at the gate; the checklist of part 2 still holds for them while you build.

1. **Both languages** — Russian and English, at their longest strings.
2. **Two themes** — light and dark.
3. **Two widths** — 390 and 1280 px.
4. **The browser tests with axe** at WCAG 2.2 AA: add or extend the `*.browser.test.tsx` of the screen's area for each new state, run it (`pnpm exec vitest run <file>`), and keep it passing.
5. **The web walk's pictures:** `pnpm build`, `pnpm --filter @promenade/mobile export:web`, then `node apps/mobile/src/routes/request/e2e/request-to-options.mjs --shots <a folder outside the repository>`, against the API of your own compose project (`PROMENADE_API`), never the owner's. For a state the walk does not reach, open the screen in a browser and take its own pictures.
6. **Look at every picture** (open each image) against the checklist of part 2, group by group, and against the approved image. Write down each miss and fix it; take new pictures after a fix.

Done when every group of the checklist holds in every picture, the axe tests pass, and your report lists under "Doubts" every miss left, with its picture and the rule it breaks.
