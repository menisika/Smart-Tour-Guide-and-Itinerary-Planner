import { pluralCategory, type PluralRules } from './plural.ts';

/**
 * How a text of the catalogue is written and filled in.
 *
 * A text is plain words with two things a translator may put between braces,
 * both in the notation of ICU MessageFormat:
 *
 *  - a place for a value: `Ready, version {version}.`
 *  - a choice of form by a count:
 *    `{count, plural, one {# Place} other {# Places}}` — the forms are those
 *    the language's plural rule names, `=0` or `=1` picks an exact number
 *    first, and `#` is the count itself. A form may hold places of its own.
 *
 * A brace is always notation: there is no way to write one as a letter, and
 * no text of an interface has needed it.
 */

/** What stands in the `{name}` places of a message. */
export type MessageValues = Readonly<Record<string, string | number>>;

type Part =
  | string
  | { readonly kind: 'place'; readonly name: string }
  | { readonly kind: 'count' }
  | {
      readonly kind: 'plural';
      readonly name: string;
      readonly forms: Readonly<Record<string, readonly Part[]>>;
    };

const NAME = /^[A-Za-z_]\w*$/;
const FORM = /^\s*(=\d+|[a-z]+)\s*\{/;

class Reader {
  position = 0;
  readonly text: string;

  constructor(text: string) {
    this.text = text;
  }

  fail(what: string): never {
    throw new Error(`A message cannot be read: ${what} at ${this.position} in "${this.text}".`);
  }

  /** Parts up to the end of the text, or up to the brace that closes a form. */
  parts(insideForm: boolean): Part[] {
    const parts: Part[] = [];
    let words = '';
    const flush = () => {
      if (words !== '') parts.push(words);
      words = '';
    };

    while (this.position < this.text.length) {
      const character = this.text.charAt(this.position);
      if (character === '}') {
        if (!insideForm) this.fail('a closing brace with nothing to close');
        flush();
        return parts;
      }
      if (character === '{') {
        flush();
        parts.push(this.braces());
      } else if (character === '#' && insideForm) {
        flush();
        parts.push({ kind: 'count' });
        this.position += 1;
      } else {
        words += character;
        this.position += 1;
      }
    }

    if (insideForm) this.fail('a form that is not closed');
    flush();
    return parts;
  }

  /** What stands between a `{` and its `}`: a place, or a choice of form. */
  braces(): Part {
    const end = this.text.indexOf('}', this.position);
    const comma = this.text.indexOf(',', this.position);
    if (end === -1) this.fail('a brace that is not closed');

    if (comma === -1 || comma > end) {
      const name = this.text.slice(this.position + 1, end).trim();
      if (!NAME.test(name)) this.fail(`"${name}" is not the name of a place`);
      this.position = end + 1;
      return { kind: 'place', name };
    }

    const name = this.text.slice(this.position + 1, comma).trim();
    if (!NAME.test(name)) this.fail(`"${name}" is not the name of a place`);
    const kind = /^\s*plural\s*,/.exec(this.text.slice(comma + 1));
    if (!kind) this.fail('only "plural" chooses a form');
    this.position = comma + 1 + kind[0].length;

    const forms: Record<string, readonly Part[]> = {};
    for (;;) {
      const form = FORM.exec(this.text.slice(this.position));
      if (!form) break;
      const selector = form[1] ?? '';
      if (selector in forms) this.fail(`the form "${selector}" is given twice`);
      this.position += form[0].length;
      forms[selector] = this.parts(true);
      this.position += 1; // the brace that closes the form
    }

    const rest = /^\s*\}/.exec(this.text.slice(this.position));
    if (!rest) this.fail('a choice of form that is not closed');
    if (!('other' in forms)) this.fail('a choice of form without "other"');
    this.position += rest[0].length;
    return { kind: 'plural', name, forms };
  }
}

const parsed = new Map<string, readonly Part[]>();

function partsOf(text: string): readonly Part[] {
  let parts = parsed.get(text);
  if (parts === undefined) {
    parts = new Reader(text).parts(false);
    parsed.set(text, parts);
  }
  return parts;
}

function fill(
  parts: readonly Part[],
  values: MessageValues,
  rules: PluralRules,
  count: number | undefined,
): string {
  let text = '';
  for (const part of parts) {
    if (typeof part === 'string') {
      text += part;
    } else if (part.kind === 'count') {
      text += count === undefined ? '#' : String(count);
    } else if (part.kind === 'place') {
      // A place with no value is left as written, so that a forgotten value
      // is seen and not hidden.
      text += part.name in values ? String(values[part.name]) : `{${part.name}}`;
    } else {
      const value = values[part.name];
      const number = typeof value === 'number' ? value : Number(value);
      const form =
        value === undefined || Number.isNaN(number)
          ? part.forms['other']
          : (part.forms[`=${number}`] ??
            part.forms[pluralCategory(rules, number)] ??
            part.forms['other']);
      text += fill(form ?? [], values, rules, Number.isNaN(number) ? undefined : number);
    }
  }
  return text;
}

/** A quotation open while a text is read: its outer or its inner marks, Russian or English. */
type Quotation = 'outer-ru' | 'inner-ru' | 'outer-en' | 'inner-en';

/**
 * Quotation marks nested as each language writes them: a quotation inside
 * another takes the inner marks — «Пекарня „Корица“», “the ‘Cinnamon’
 * bakery” — and not the outer ones twice, which read as two closings. This is
 * what a name with quotes of its own needs when a text puts it in quotes:
 * `К месту «{name}»` with `Пекарня «Корица»`. The outer marks are `«»` and
 * `“”`, the inner `„“` and `‘’`; an apostrophe (`’`) outside an inner
 * quotation stays as it is, and so does a mark with nothing to close.
 */
export function nestQuotes(text: string): string {
  if (!/[«»“”„]/.test(text)) return text;
  const open: Quotation[] = [];
  const inside = (quotation: Quotation) => open.includes(quotation);
  let nested = '';
  for (const character of text) {
    const last = open.at(-1);
    if (character === '«') {
      const inner = inside('outer-ru');
      open.push(inner ? 'inner-ru' : 'outer-ru');
      nested += inner ? '„' : '«';
    } else if (character === '„') {
      open.push('inner-ru');
      nested += '„';
    } else if (character === '»' && (last === 'inner-ru' || last === 'outer-ru')) {
      open.pop();
      nested += last === 'inner-ru' ? '“' : '»';
    } else if (character === '“' && last === 'inner-ru') {
      open.pop();
      nested += '“';
    } else if (character === '“') {
      const inner = inside('outer-en');
      open.push(inner ? 'inner-en' : 'outer-en');
      nested += inner ? '‘' : '“';
    } else if (character === '”' && (last === 'inner-en' || last === 'outer-en')) {
      open.pop();
      nested += last === 'inner-en' ? '’' : '”';
    } else {
      nested += character;
    }
  }
  return nested;
}

/**
 * `text` with `values` in its places, and with each choice of form made by
 * `rules`; a quotation that a value puts inside another takes the inner
 * marks ({@link nestQuotes}). Throws when the text cannot be read; the tests
 * of the catalogue read every text of every language.
 */
export function formatMessage(text: string, values: MessageValues, rules: PluralRules): string {
  return nestQuotes(fill(partsOf(text), values, rules, undefined));
}

/** What a text asks to be given: its places, and the forms of each choice it makes. */
export interface MessageShape {
  /** The names of every value the text uses, sorted. */
  readonly places: readonly string[];
  /** For each choice of form: the value that decides, and the forms written. */
  readonly choices: readonly { readonly name: string; readonly forms: readonly string[] }[];
}

/** Reads `text` and says what it asks for. Throws when it cannot be read. */
export function shapeOf(text: string): MessageShape {
  const places = new Set<string>();
  const choices: { name: string; forms: string[] }[] = [];

  const walk = (parts: readonly Part[]) => {
    for (const part of parts) {
      if (typeof part === 'string' || part.kind === 'count') continue;
      places.add(part.name);
      if (part.kind === 'plural') {
        choices.push({ name: part.name, forms: Object.keys(part.forms) });
        Object.values(part.forms).forEach(walk);
      }
    }
  };
  walk(partsOf(text));

  return { places: [...places].sort(), choices };
}
