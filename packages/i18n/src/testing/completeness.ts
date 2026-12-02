import type { Language } from '../language.ts';
import { english } from '../languages/en.ts';
import { shapeOf } from '../message.ts';
import { categoriesOf } from '../plural.ts';

/**
 * What is wrong with the texts of a language, one line per fault; empty when
 * it is whole. The reference is English, the language the keys are read from.
 *
 * The same check runs over every language of the catalogue and over the
 * fixture of a third one, so a language added later is held to it without a
 * test being written for it.
 */
export function languageProblems(language: Language): readonly string[] {
  const problems: string[] = [];
  const texts: Readonly<Record<string, string | undefined>> = language.messages;

  let forms: readonly string[];
  try {
    forms = categoriesOf(language.plural);
  } catch (error) {
    return [String(error)];
  }

  for (const key of Object.keys(texts)) {
    if (!Object.hasOwn(english.messages, key))
      problems.push(`${key}: no such key in the catalogue`);
  }

  for (const [key, reference] of Object.entries(english.messages)) {
    const text = texts[key];
    if (text === undefined || text.trim() === '') {
      problems.push(`${key}: no text`);
      continue;
    }

    let shape;
    try {
      shape = shapeOf(text);
    } catch (error) {
      problems.push(`${key}: ${String(error)}`);
      continue;
    }

    const expected = shapeOf(reference);
    if (shape.places.join() !== expected.places.join()) {
      problems.push(
        `${key}: has the places {${shape.places.join(', ')}}, the catalogue asks for {${expected.places.join(', ')}}`,
      );
    }
    for (const choice of shape.choices) {
      const written = choice.forms.filter((form) => !form.startsWith('='));
      for (const form of forms) {
        if (!written.includes(form)) {
          problems.push(`${key}: the choice by {${choice.name}} has no form "${form}"`);
        }
      }
      for (const form of written) {
        if (!forms.includes(form)) {
          problems.push(
            `${key}: the choice by {${choice.name}} writes the form "${form}", which the plural rule of the language never chooses`,
          );
        }
      }
    }
  }

  return problems;
}
