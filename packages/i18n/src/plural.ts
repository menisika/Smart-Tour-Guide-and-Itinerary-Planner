/**
 * Which form of a word a count asks for.
 *
 * A language states its rule as text, in the notation of the Unicode CLDR
 * ("i % 10 = 1 and i % 100 != 11"), and this file reads it. The rule is
 * therefore part of the texts of a language: a new language brings its own
 * and no code changes (`I18N-3`), and the form chosen does not depend on what
 * the JavaScript engine of a phone happens to know about that language.
 */

/** The forms CLDR names. `other` is the one every language has. */
export const pluralCategories = ['zero', 'one', 'two', 'few', 'many', 'other'] as const;
export type PluralCategory = (typeof pluralCategories)[number];

/**
 * The rule of one language: for each form it has besides `other`, the
 * condition a number meets to take that form. A number that meets none is
 * `other`. The conditions are tried in the order of {@link pluralCategories}.
 *
 * The notation is the one of CLDR's plural rules, without the samples after
 * `@`: the operands `n`, `i`, `v`, `w`, `f`, `t`, `e` and `c`, a remainder
 * (`i % 10`), `=` and `!=`, a list of values and ranges (`2..4, 9`), `and`,
 * `or`.
 */
export type PluralRules = Readonly<Partial<Record<Exclude<PluralCategory, 'other'>, string>>>;

/** What CLDR calls the operands of a number. */
interface Operands {
  /** The absolute value. */
  readonly n: number;
  /** Its integer part. */
  readonly i: number;
  /** How many fraction digits it is written with. */
  readonly v: number;
  /** The same without trailing zeros. */
  readonly w: number;
  /** The fraction digits, as an integer. */
  readonly f: number;
  /** The same without trailing zeros. */
  readonly t: number;
  /** The exponent of a compact notation; a count is never written so. */
  readonly e: number;
  readonly c: number;
}

type Condition = (operands: Operands) => boolean;

const RELATION =
  /^([nivwftec])(?:\s*%\s*(\d+))?\s*(!=|=)\s*(\d+(?:\.\.\d+)?(?:\s*,\s*\d+(?:\.\.\d+)?)*)$/;

function parseRelation(text: string, rule: string): Condition {
  const match = RELATION.exec(text.trim());
  if (!match) {
    throw new Error(`A plural rule cannot be read: "${rule}" (at "${text.trim()}").`);
  }
  const [, operand, modulus, operator, list] = match as unknown as [
    string,
    keyof Operands,
    string | undefined,
    '=' | '!=',
    string,
  ];
  const divisor = modulus === undefined ? null : Number(modulus);
  if (divisor === 0) {
    throw new Error(`A plural rule takes a remainder of a division by zero: "${rule}".`);
  }
  const ranges = list.split(',').map((item) => {
    const [from = '', to = from] = item.trim().split('..');
    return [Number(from), Number(to)] as const;
  });

  return (operands) => {
    const value = divisor === null ? operands[operand] : operands[operand] % divisor;
    // A range holds integers only: 1.5 is not within 1..2.
    const within = ranges.some(
      ([from, to]) => value >= from && value <= to && (from === to || Number.isInteger(value)),
    );
    return operator === '=' ? within : !within;
  };
}

function parseCondition(rule: string): Condition {
  const alternatives = rule
    .split(/\bor\b/)
    .map((alternative) =>
      alternative.split(/\band\b/).map((relation) => parseRelation(relation, rule)),
    );
  return (operands) =>
    alternatives.some((relations) => relations.every((relation) => relation(operands)));
}

const parsed = new Map<string, Condition>();

function conditionOf(rule: string): Condition {
  let condition = parsed.get(rule);
  if (condition === undefined) {
    condition = parseCondition(rule);
    parsed.set(rule, condition);
  }
  return condition;
}

/** The operands of a number, or `null` for one that has no decimal writing. */
function operandsOf(count: number): Operands | null {
  if (!Number.isFinite(count)) return null;
  const written = String(Math.abs(count));
  // A number so large or so small that it is written with an exponent is no count.
  if (!/^\d+(\.\d+)?$/.test(written)) return null;

  const [integer = '0', fraction = ''] = written.split('.');
  const trimmed = fraction.replace(/0+$/, '');
  return {
    n: Math.abs(count),
    i: Number(integer),
    v: fraction.length,
    w: trimmed.length,
    f: fraction === '' ? 0 : Number(fraction),
    t: trimmed === '' ? 0 : Number(trimmed),
    e: 0,
    c: 0,
  };
}

/**
 * The form `count` takes under `rules`. Throws when a rule cannot be read —
 * which the tests of the catalogue find before a person does.
 */
export function pluralCategory(rules: PluralRules, count: number): PluralCategory {
  const operands = operandsOf(count);
  if (operands === null) return 'other';

  for (const category of pluralCategories) {
    if (category === 'other') continue;
    const rule = rules[category];
    if (rule !== undefined && conditionOf(rule)(operands)) return category;
  }
  return 'other';
}

/** The forms a language with these rules has, `other` last. Reads every rule. */
export function categoriesOf(rules: PluralRules): readonly PluralCategory[] {
  const categories: PluralCategory[] = [];
  for (const category of pluralCategories) {
    if (category === 'other') continue;
    const rule = rules[category];
    if (rule === undefined) continue;
    conditionOf(rule);
    categories.push(category);
  }
  return [...categories, 'other'];
}
