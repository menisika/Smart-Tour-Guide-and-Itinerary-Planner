# The rules of a screen

What every screen of Promenade does, beyond being made of the design system's components: in the mockups of `design/`, in the application and the public web (`apps/mobile`), and in the console. Read it before drawing or building a screen.

A screen is built to these rules by the `build-screen` skill and closes when it passes that skill's self-check. The front review — the `ui-review` skill and its rubric in [`.claude/agents/ui-reviewer.md`](../.claude/agents/ui-reviewer.md) — runs once per stage, at the gate that closes it, over every screen the stage built or changed.

These rules sit beside three other sources, and do not repeat them:

- [the design system](../design/system/README.md) — tokens, components, materials, and what `pnpm lint:design` and the components pages already check;
- [the brief](../design/brief.md) — section 2, what the product should feel like, and section 3, what it must never look like;
- [the approved screens](../design/approved/README.md) — the fixed reference a built screen is compared with. Where an approved image lacks something these rules ask for — a sign, a brand mark, a state — the built screen follows the rules, and its pull request says so.

## 1. Signs

**1.1 A sign goes wherever it saves reading.** Beside the name of a field, a value, a button, an option, a part of a page: wherever a person who knows the convention grasps what it is in one look, without reading the words. The sign is what the eye takes first; the words confirm it. The owner's examples: the Apple and Google marks on signing in through them (section 2), signs on buttons and fields.

**1.2 Only the standard meaning.** A sign means what it means in the platform's own applications and in the leading map and travel applications: a magnifier searches, a pin is a place, a clock is a time, a person is a person. A sign a person would have to learn is not used, however apt it looks to whoever drew it. Few signs are understood with no words at all ([Nielsen Norman Group](https://www.nngroup.com/articles/icon-usability/)); a heart, a star, a clock meaning "history" and three lines meaning "menu" are read differently by different people and always carry their words.

**1.3 A sign stands alone only where everyone reads it.** Close, back, search, share, "more", play and pause, add, and the map's own controls (locate, layers, compass, zoom). Each has its name for screen readers — the action, not the picture (`ICON_NAMES` in `design/system/icons.js`) — and its platform's target: 44 × 44 pt on iOS and the web, 48 × 48 dp on Android. Every other sign has its words beside it, always visible: never a label that appears only on hover.

**1.4 A sign is left out** where it repeats the sign or the word beside it, where every row of a list of like things would carry the same one (sign what differs between them), inside running text, and as decoration.

**1.5 One hand.** Every sign comes from `design/system/icons.js` — a 24-unit grid, the line of the token `size.icon-stroke`, round caps and joins, open shapes — and reaches the applications through `pnpm design:build`. A sign the set lacks is drawn there in that hand, or taken from [Lucide](https://lucide.dev/license) (ISC) or [Tabler](https://github.com/tabler/tabler-icons) (MIT), whose grid and line match: its source goes in a comment beside it, and the set gets a row in [the brief's licences](../design/brief.md#8-licences). No second set is loaded at run time, and a pictographic character is never a sign. SF Symbols are not copied: their licence is for Apple's platforms.

**1.6 Size and colour.** `icon-s` (16) beside a line of text, `icon` (24) in a control. A sign takes the ink of the words it stands for: beside the name of a field, the ink of names (`ink-label`). A sign of a state — on time, late, closed — takes that state's colour, and the state is said in words as well.

**1.7 Filled means chosen.** An outlined sign with a filled twin shows the filled one only for what is selected or on: the current tab, a switched-on choice. A shape that is solid by nature (play, a dot) is always filled.

**1.8 The platform's own signs.** Back, share and "more" follow the platform (`platformIcon`); so do the system's own controls. For the rest, the sign Apple and Material use for the same action: a check for done, a cross for cancel, a bin for delete, a plus for add, a funnel for a filter, a pencil for edit ([Apple, icons](https://developer.apple.com/design/human-interface-guidelines/icons)).

**1.9 A Place shows the sign of its kind** (`kindSigns`), so that a list of stops reads as what they are before their names are read.

## 2. Brand marks: signing in through Apple and Google

A brand mark is its owner's artwork, not a sign of the set: it is never redrawn, recoloured, tinted with the text, stroked or cropped. The files come from the owners' own pages — [Apple Design Resources](https://developer.apple.com/design/resources/) and the [Sign in with Google branding guidelines](https://developers.google.com/identity/branding-guidelines) — with their terms recorded in the brief's licences. Measures below are as those pages gave them on 3 December 2026; the pages win when they change.

- **The words.** "Continue with Apple" and "Continue with Google" — or "Sign in with" / "Sign up with", one variant across the product; in Russian as the owners' own buttons say it. Never the brand's name alone.
- **Equal weight.** The two buttons are the same size as each other and as any other way of signing in, and in view without scrolling. Offering Google means offering Apple too ([App Store Review Guideline 4.8](https://developer.apple.com/app-store/review/guidelines/#login-services)).
- **Apple.** Black on a light ground, white on a dark one, or white with an outline on white; the mark and the title in the same colour; at least 140 × 30 pt, the title 43 % of the button's height; the corner like the other buttons'. On iOS it is the system's own button (`AppleAuthenticationButton` of `expo-apple-authentication`), which the system translates and names for VoiceOver; on Android and the web, a button of our own to these measures ([Apple, Sign in with Apple](https://developer.apple.com/design/human-interface-guidelines/sign-in-with-apple)).
- **Google.** The full-colour "G", never in one colour, on one of its three buttons: light (fill #FFFFFF, a 1 px edge #747775, text #1F1F1F), dark (fill #131314, edge #8E918F, text #E3E3E3) or neutral (fill #F2F2F2, no edge, text #1F1F1F). The "G" alone, outside its button and without its words, is not a button.
- **Logo-only buttons** are kept for a row too narrow for words, square, with the mark at the owner's proportions — and then both brands are logo-only.

## 3. A glance

**3.1 Three inks.** The name of a field or of a measure is in `ink-label` and the `label` or `caption` role; its value in `ink`, larger and heavier; what else is said of it in `ink-2`. A person finds the value without reading the name.

**3.2 One main action** on a screen or a sheet, in the accent, and on a phone in the lower part a thumb reaches (the token `reach`). Every other action recedes.

**3.3 One thing dominates.** Each screen has one element the eye lands on first, and emphasis is spent once. The order of the page is the order of use.

**3.4 Space groups.** Things that belong together sit closer than the groups they form; a container or a line is drawn only where space alone cannot group.

**3.5 Numbers are set to be compared:** tabular figures, the unit smaller than its number, one format for a time and a distance everywhere.

**3.6 A state is never colour alone:** it has its words, and a sign where one is standard.

## 4. What reads as made by a machine

The owner reads a template look as a machine's work, and a flat screen of text as one too. Every line of the brief's "never" list holds. Beyond it, each of these is a **tell**; count them. A pattern the design system chose and gave its reason for is not a tell; the same pattern put in by default is.

| Tell                                                                                                                        | What is done here instead                                                                                          |
| --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| A gradient wash, a glow, a halo, gradient text                                                                              | Colour by role from the tokens; a solid main action.                                                               |
| Type with no voice: one face and weight, sizes that barely differ                                                           | The three faces by what they say: Unbounded for numbers, Onest for the timetable's words, the serif for the guide. |
| A grid of identical rounded cards; cards inside cards; one radius and one shadow for all                                    | A sequence drawn as a sequence; the first option larger; a list with dividers; a container only where it groups.   |
| The same space between everything                                                                                           | Tight inside a group, loose between groups.                                                                        |
| Emoji or pictographic characters as signs; a sparkle for "smart"                                                            | Signs of the set, with words (section 1).                                                                          |
| A rounded tile behind a sign above every heading; a kicker that repeats its heading; 01 / 02 / 03 on what is not a sequence | The content first; a number only on what is counted.                                                               |
| Glass as decoration, or under text that is read                                                                             | Glass is the layer of controls; text that is read sits on a solid page.                                            |
| Grey text on grey, or on colour                                                                                             | The inks of the tokens, whose pairs `pnpm lint:design` measures.                                                   |
| Everything centred; every button a main one                                                                                 | Text set from its start; one main action (3.2).                                                                    |
| A hairline border with a wide soft shadow; a shadow on what does not float                                                  | Elevation only for what floats over the map or the page.                                                           |
| A pill, a badge or a dot on every item; a pulsing dot                                                                       | A mark only for a real state.                                                                                      |
| A coloured stripe at the edge of a card                                                                                     | The accent for what is chosen.                                                                                     |
| A big number with a small label as decoration; a figure nobody uses                                                         | The figures a walker uses: minutes, metres, the time of arrival.                                                   |
| An illustration of shapes, a stock picture, an empty grey box                                                               | The photograph of the Place with its author, the Place's plan, the map.                                            |
| Generic words: "Get started", "Learn more", "seamless", "all-in-one"                                                        | A verb that says what happens: "Build the Route", "Another option".                                                |
| Only the full state designed                                                                                                | Loading, empty, error and offline drawn as carefully (5.2).                                                        |
| The same fade and slide on everything; bounce and elastic easing                                                            | The motion tokens; movement that answers the person's own action.                                                  |
| A dark theme of neon glows                                                                                                  | The dark theme of the tokens.                                                                                      |
| A screen of text alone where the subject has signs, a map, a photograph or depth                                            | The map, the photograph, the signs and the material of the design system.                                          |

Sources: the brief, section 3; [Anthropic, frontend design](https://raw.githubusercontent.com/anthropics/skills/main/skills/frontend-design/SKILL.md); the detector rules of [Impeccable](https://github.com/pbakaus/impeccable). No validated measure of "made by a machine" exists; the count is the reviewer's prompt for judgement, with four or more tells capping a screen (the rubric).

## 5. Interaction

**5.1 Every action answers within 0.4 s:** the control shows it was pressed at once, and a placeholder or a progress follows while the work runs.

**5.2 Every screen that waits for data draws four more states:** loading, empty (what will appear, and how to get it), error (what happened in words, and what to do — a way to try again) and offline. None is left to a default.

**5.3 A way back from everything.** A sheet closes by its button and by a swipe; leaving a form with changes asks first; nothing a person made is lost without a question.

**5.4 The platform's conventions** for navigation, back, sheets, bars and system controls (the brief, section 2, quality 5). Glass on iOS and the web is the layer of controls only; Android draws Material 3 surfaces.

**5.5 Few choices, in order,** the one recommended marked, a sensible value already chosen.

**5.6 A drag has a tap** that does the same (WCAG 2.2, 2.5.7).

## 6. Accessibility beyond what the checks measure

`pnpm lint:design` measures the colour pairs and declared sizes; axe-core runs on the components pages (`pnpm test`) and on every step of the end-to-end walks (`pnpm test:e2e:web`). What they cannot see, you look at:

- text over a photograph, the map or glass, at its worst point;
- the name a screen reader says for each control that is only a sign: the action, and containing the visible label where there is one (2.5.3);
- text at 200 %: nothing cut, nothing overlapping, nothing lost (1.4.4);
- focus visible, and never hidden under a bar or a sheet (2.4.7, 2.4.11);
- "reduce motion" and "reduce transparency" honoured.

## 7. Words on a screen

**7.1 No identifier is shown:** not a city's or an area's identifier, not the key of a kind (`memorial-plaque`), not an error code, not a key of the catalogue. A kind is shown by its name in the language.

**7.2 The glossary's terms,** in both languages, as their speakers write them; dates, times and numbers through the formatters of `packages/i18n`.

**7.3 A button says what it does,** and one action has one verb on every screen.
