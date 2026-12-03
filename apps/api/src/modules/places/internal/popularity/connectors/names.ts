/**
 * Names as a strict match compares them (research report 04, section 6):
 * Unicode compatibility form, lower case, the letters the configuration
 * folds into one, no apostrophes, no punctuation, single spaces. Two names
 * match only when they are equal after this.
 */
export function normalisedName(
  name: string,
  letterFolds: Readonly<Record<string, string>>,
): string {
  let text = name.normalize('NFKC').toLowerCase();
  for (const [from, to] of Object.entries(letterFolds)) {
    text = text.split(from.toLowerCase()).join(to.toLowerCase());
  }
  return text
    .replace(/['’ʼ`]/g, '')
    .replace(/[\p{P}\p{S}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
