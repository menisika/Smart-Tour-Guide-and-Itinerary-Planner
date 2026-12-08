/**
 * The page the owner opens on each phone (S1.2-06): the test Route, its link
 * to each map application cut at every length, the links that leave the
 * start out, and its GPX and KML files. Plain HTML that reads on a phone, with
 * no script: a link opens in a new tab with no opener, as the web build of
 * the product opens it (`apps/mobile/src/handover/system.web.ts`), so the
 * phone hands it to the application the same way.
 */
import {
  degreesText,
  type HandoverRoute,
  type LinkTarget,
  ODBL_ADDRESS,
  OPENSTREETMAP_CREDIT,
} from '@promenade/geo';

import type { FromHere, TargetCuts } from './cuts.ts';

/** A file of the Route as the page offers it. */
export interface PageFile {
  readonly label: string;
  readonly fileName: string;
  /** Where the phone downloads it, beside the page. */
  readonly address: string;
}

export interface CheckPage {
  /** The Route as it is handed over, its Route Page at the address the phone reaches. */
  readonly route: HandoverRoute;
  readonly cuts: readonly TargetCuts[];
  readonly fromHere: readonly FromHere[];
  readonly files: readonly PageFile[];
  /** The link preview's image of the Route Page, at the address the phone reaches. */
  readonly previewAddress: string;
  /** The version of the Route the page was made from. */
  readonly versionId: string;
  readonly madeAt: Date;
}

/** What each target is called on the page, by its identifier. */
const TARGET_NAMES: Readonly<Record<string, string>> = {
  yandex: 'Yandex Maps',
  google: 'Google Maps',
  apple: 'Apple Maps',
};

/**
 * What the documentation of a target says of its limit, where it says
 * anything (ADR-0032, facts): a length the page marks beside today's data.
 */
const DOCUMENTED: Readonly<Record<string, { readonly stops: number; readonly note: string }>> = {
  google: {
    stops: 11,
    note: 'Its documentation: 3 waypoints in a phone’s browser (5 stops, today’s data), 9 otherwise (11 stops).',
  },
};

/** How the Route goes, as the page says it. */
const MODE_WORDS: Readonly<Record<HandoverRoute['travelMode'], string>> = {
  foot: 'on foot',
  bicycle: 'by bicycle',
  car: 'by car',
};

const nameOf = (target: LinkTarget) => TARGET_NAMES[target.id] ?? target.id;

/** Text made safe in HTML, in an element or in a quoted attribute. */
export function html(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * An anchor that opens in a new tab with no opener, as the web build opens a
 * link. Its name for a screen reader, when it has one, begins with the text
 * it shows (WCAG 2.5.3).
 */
const outLink = (
  address: string,
  text: string,
  more: { readonly label?: string; readonly className?: string } = {},
) =>
  `<a${more.className === undefined ? '' : ` class="${more.className}"`} href="${html(address)}" target="_blank" rel="noopener noreferrer"${more.label === undefined ? '' : ` aria-label="${html(`${text}${more.label}`)}"`}>${html(text)}</a>`;

const STYLE = `
  :root { color-scheme: light dark; --ink: #1c1b1a; --muted: #5d5a55; --line: #d9d5ce; --ground: #fbfaf7; --mark: #0b5cad; --today: #8a4b00; }
  @media (prefers-color-scheme: dark) { :root { --ink: #f2f0ec; --muted: #b9b4ab; --line: #4a4640; --ground: #1d1c1a; --mark: #7fb6f2; --today: #f0b36a; } }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--ground); color: var(--ink); font: 17px/1.45 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
  main { max-width: 42rem; margin: 0 auto; padding: 1rem 1rem 3rem; }
  h1 { font-size: 1.45rem; line-height: 1.2; margin: 0.5rem 0 0.25rem; }
  h2 { font-size: 1.2rem; margin: 2rem 0 0.5rem; padding-top: 1rem; border-top: 1px solid var(--line); }
  p, li { max-width: 38rem; }
  .muted { color: var(--muted); font-size: 0.94rem; }
  img { display: block; width: 100%; height: auto; border: 1px solid var(--line); border-radius: 8px; margin: 0.75rem 0; }
  a { color: var(--mark); }
  a:focus-visible { outline: 3px solid var(--mark); outline-offset: 2px; }
  .all, .file, .here { display: flex; align-items: center; min-height: 48px; padding: 0.5rem 1rem; margin: 0.5rem 0; border: 2px solid var(--mark); border-radius: 10px; font-weight: 600; text-decoration: none; }
  ul.cuts { list-style: none; padding: 0; margin: 0.5rem 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(52px, 1fr)); gap: 8px; }
  ul.cuts a { display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 52px; border: 1px solid var(--line); border-radius: 8px; font-weight: 600; text-decoration: none; font-variant-numeric: tabular-nums; }
  ul.cuts a.today { border: 2px solid var(--today); color: var(--today); }
  ul.cuts a.documented { border: 2px dashed var(--mark); }
  ul.cuts small { font-size: 0.7rem; font-weight: 400; }
  ol.stops { padding-left: 2rem; font-variant-numeric: tabular-nums; }
  ol.stops .at { color: var(--muted); font-size: 0.85rem; white-space: nowrap; }
  footer { margin-top: 2.5rem; color: var(--muted); font-size: 0.85rem; }
`;

function targetSection({ target, cuts, partsToday }: TargetCuts, all: number): string {
  const documented = DOCUMENTED[target.id];
  const full = cuts[cuts.length - 1];
  const buttons = cuts
    .slice(0, -1)
    .map((cut) => {
      const today = cut.stops === target.pointsPerLink;
      const told = documented?.stops === cut.stops;
      const className = today ? 'today' : told ? 'documented' : '';
      const mark = today ? 'today' : told ? 'docs' : '';
      const shown = mark === '' ? String(cut.stops) : `${String(cut.stops)} ${mark}`;
      const meaning = today
        ? ', the number in its data today'
        : told
          ? ', the number its documentation gives'
          : '';
      return `<li><a${className === '' ? '' : ` class="${className}"`} href="${html(cut.link)}" target="_blank" rel="noopener noreferrer" aria-label="${html(`${shown}: the first ${String(cut.stops)} stops in ${nameOf(target)}${meaning}`)}">${String(cut.stops)}${mark === '' ? '' : ` <small>${mark}</small>`}</a></li>`;
    })
    .join('');
  return `
<section aria-labelledby="t-${html(target.id)}">
  <h2 id="t-${html(target.id)}">${html(nameOf(target))}</h2>
  <p class="muted">Today’s data: ${String(target.pointsPerLink)} stops a link${documented === undefined ? ', a starting value' : ''}; the Route Page hands this Route over in ${String(partsToday)} ${partsToday === 1 ? 'link' : 'links'}.${documented === undefined ? '' : ` ${html(documented.note)}`}</p>
  ${full === undefined ? '' : outLink(full.link, `All ${String(all)} stops`, { label: ` in ${nameOf(target)}`, className: 'all' })}
  <p>The first stops only, by how many:</p>
  <ul class="cuts">${buttons}</ul>
</section>`;
}

/** The page, as one HTML document. */
export function pageOf(check: CheckPage): string {
  const { route } = check;
  const all = route.points.length;
  const stops = route.points
    .map(
      (point) =>
        `<li>${html(point.name)} <span class="at">${degreesText(point.latitude)}, ${degreesText(point.longitude)}</span></li>`,
    )
    .join('');
  const fromHere = check.fromHere
    .map((one) =>
      outLink(one.link, `${nameOf(one.target)}: from here to stop ${String(one.stops)}`, {
        label: `, from where the phone is through the first ${String(one.stops)} stops`,
        className: 'here',
      }),
    )
    .join('\n  ');
  const files = check.files
    .map(
      (file) =>
        `<a class="file" href="${html(file.address)}" download="${html(file.fileName)}">${html(`${file.label} · ${file.fileName}`)}</a>`,
    )
    .join('\n  ');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${html(`Handing a Route over: ${route.name}`)}</title>
<style>${STYLE}</style>
</head>
<body>
<main>
<h1>Handing a Route over</h1>
<p class="muted">The check of S1.2-06. Write what each application does into the table of <code>docs/checks/S1.2-06.md</code>.</p>
<p><strong>${html(route.name)}</strong>: ${String(all)} stops, ${MODE_WORDS[route.travelMode]}.${route.pageAddress === null ? '' : ` ${outLink(route.pageAddress, 'Its Route Page')}`}</p>
<img src="${html(check.previewAddress)}" alt="${html(`The line of ${route.name}, its stops numbered 1 to ${String(all)} in order`)}" width="1200" height="630">
<p><a href="#stops">The ${String(all)} stops by name, in order</a></p>

<h2>How to read a link</h2>
<ol>
  <li>Open “All ${String(all)} stops”. The application has taken it whole when it lists all ${String(all)} stops — the start, each stop between and the end — in the order of the list below.</li>
  <li>If it has not, open the numbers below: the first stops only. Halve between the most that came whole and the fewest that did not, until they are one apart.</li>
  <li>Note whether the application or the browser opened the link. Each link opens in a new tab, as the product’s web opens it; come back to this tab for the next one.</li>
</ol>
<p class="muted">On the buttons, “today” is the number in the target’s data now, and “docs” the number its documentation gives.</p>
${check.cuts.map((one) => targetSection(one, all)).join('\n')}

<h2>From where the phone is</h2>
<p>A Route that begins at the person’s position hands no start over: these links leave it out, and the application should begin where the phone is.</p>
  ${fromHere}

<h2>Files</h2>
<p>Download a file, then hand it on with Share: on the iPhone from Files (Downloads), on Android from the Files or Downloads application. Note which map applications the share sheet offers and whether each shows the ${String(all)} stops.</p>
  ${files}

<h2 id="stops">The stops, in order</h2>
<ol class="stops">${stops}</ol>

<footer>
  <p>Made on ${html(check.madeAt.toISOString().replace('T', ' ').slice(0, 16))} UTC from version ${html(check.versionId)} of the Route by <code>pnpm check:handover</code>. Each link is made by the target’s own function of <code>@promenade/geo</code>.</p>
  <p>Places and coordinates: ${html(OPENSTREETMAP_CREDIT)}, <a href="${html(ODBL_ADDRESS)}">ODbL</a>.</p>
</footer>
</main>
</body>
</html>
`;
}
