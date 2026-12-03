/**
 * Just enough of wikitext to read the listings of a travel guide: the calls
 * of some templates, nesting respected, with their named parameters, and the
 * plain text of a parameter. Carried over from the city-data spike
 * (`spikes/`, its `wikitext.ts`).
 */

export interface TemplateCall {
  /** In lower case, with `_` read as a space. */
  readonly name: string;
  /** Named parameters, by lower-case name. */
  readonly params: Readonly<Record<string, string>>;
}

/** Every call of the named templates (names in any case), in the order of the text. */
export function templateCalls(wikitext: string, names: readonly string[]): TemplateCall[] {
  const wanted = new Set(names.map((name) => name.toLowerCase()));
  const calls: TemplateCall[] = [];
  let index = 0;
  while (index < wikitext.length) {
    const start = wikitext.indexOf('{{', index);
    if (start === -1) break;
    const nameEnd = wikitext.slice(start + 2).search(/\||\}\}/);
    const name = wikitext
      .slice(start + 2, start + 2 + Math.max(0, nameEnd))
      .trim()
      .toLowerCase()
      .replace(/_/g, ' ');
    if (!wanted.has(name)) {
      index = start + 2;
      continue;
    }
    const end = endOfTemplate(wikitext, start);
    if (end === -1) break;
    calls.push({ name, params: parametersOf(wikitext.slice(start + 2, end - 2)) });
    index = end;
  }
  return calls;
}

/** The index just past the `}}` that closes the template opened at `start`, or -1. */
function endOfTemplate(wikitext: string, start: number): number {
  let depth = 0;
  for (let index = start; index < wikitext.length - 1; index += 1) {
    const two = wikitext.slice(index, index + 2);
    if (two === '{{') {
      depth += 1;
      index += 1;
    } else if (two === '}}') {
      depth -= 1;
      index += 1;
      if (depth === 0) return index + 1;
    }
  }
  return -1;
}

/** Splits `name|a=1|b=[[x|y]]|c={{t|z}}` at the bars of the top level only. */
function parametersOf(body: string): Record<string, string> {
  const parts: string[] = [];
  let curly = 0;
  let square = 0;
  let current = '';
  for (let index = 0; index < body.length; index += 1) {
    const two = body.slice(index, index + 2);
    if (two === '{{') curly += 1;
    else if (two === '}}') curly -= 1;
    else if (two === '[[') square += 1;
    else if (two === ']]') square -= 1;
    if (body[index] === '|' && curly === 0 && square === 0) {
      parts.push(current);
      current = '';
    } else {
      current += body[index] ?? '';
    }
  }
  parts.push(current);

  const params: Record<string, string> = {};
  for (const part of parts.slice(1)) {
    const equals = part.indexOf('=');
    if (equals === -1) continue;
    params[part.slice(0, equals).trim().toLowerCase()] = part.slice(equals + 1).trim();
  }
  return params;
}

/** `[[Target|text]] and ''more''` becomes `text and more`. */
export function plainText(wikitext: string): string {
  return wikitext
    .replace(/<ref[^>]*>[\s\S]*?<\/ref>|<ref[^>]*\/>/g, '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1')
    .replace(/\{\{[^{}]*\}\}/g, '')
    .replace(/'{2,}/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}
