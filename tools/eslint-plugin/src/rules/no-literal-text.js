/**
 * @fileoverview A screen writes out no text of its own: every word a person
 * reads or hears comes from the catalogue of `@promenade/i18n` (step S1.1-08,
 * `I18N-1`).
 *
 * A text written out in a screen exists in one language only, is not found
 * by the check that every key has a text in every language, and stays as it
 * is when the person switches the language of the interface.
 *
 * What it reports:
 *  - words between the tags of an element: `<Text>Settings</Text>`;
 *  - a string as a child of an element: `{'Settings'}`, `` {`Stop ${n}`} ``;
 *  - a string as the value of a property that is read or heard as text — a
 *    name ending in `label`, `title`, `hint`, `placeholder`, `description`,
 *    `caption`, `message`, and `alt`, `text`, `aria-valuetext`:
 *    `aria-label="Back"`, `options={{ title: 'Routes' }}`;
 *  - a string as the value of any other property when it reads as words: it
 *    begins with a capital letter (`word="Save"`) or has two words in it
 *    (`say="try again"`);
 *  - a string with a letter of a script other than Latin, wherever it stands
 *    in the file: no identifier, address or name of a style is written so.
 *
 * A value is followed through `a ? b : c`, `a && b`, `a ?? b`, `a + b`, a
 * template, an array, an object and a constant of the same file, so a text
 * cannot be hidden one step away.
 *
 * What it allows: anything that is not a literal — which is how a text of the
 * catalogue arrives, `t('settings.title')` — and a literal with no letter in
 * it: a number, a dash, a sign between two values.
 *
 * What it cannot see: a text handed to a function (`Alert.alert('Saved')`) or
 * built in another file. Those are found by the one who reads the screen in
 * the second language.
 */

const LETTER = /\p{L}/u;
/** A letter that is not Latin: Cyrillic, Greek, Arabic and every other script. */
const LETTER_OF_ANOTHER_SCRIPT = /[^\P{L}\p{Script=Latin}]/u;
const CAPITALISED_WORD = /^\s*\p{Lu}\p{Ll}+/u;
const TWO_WORDS = /(?:^|\s)\p{L}{2,}[.,!?:;…]?\s+\p{L}{2,}/u;

/** The name of a property whose value a person reads or hears. */
const TEXT_PROPERTY =
  /^(?:alt|text)$|(?:label|title|hint|placeholder|description|caption|message|valuetext)$/i;

/**
 * Properties whose value is notation — a list of classes, a path of a
 * drawing, an address — however much it looks like words.
 */
const NOTATION_PROPERTIES = [
  'className',
  'class',
  'style',
  'id',
  'key',
  'testID',
  'href',
  'src',
  'd',
  'points',
  'viewBox',
  'transform',
  'accept',
  'rel',
  'type',
  'role',
];

/** How far a value is followed through constants before the rule gives up. */
const MAX_DEPTH = 8;

/** @param {any} key @param {boolean} computed */
function nameOf(key, computed) {
  if (!key) return undefined;
  if (key.type === 'Identifier' && !computed) return key.name;
  if (key.type === 'Literal' && typeof key.value === 'string') return key.value;
  return undefined;
}

/** @type {import('eslint').Rule.RuleModule} */
const rule = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Take every text a person reads or hears from the catalogue of `@promenade/i18n`, never from a string written out in a screen (S1.1-08).',
    },
    schema: [
      {
        type: 'object',
        properties: {
          /** More properties whose value is notation and not words. */
          notation: { type: 'array', items: { type: 'string' }, uniqueItems: true },
        },
        additionalProperties: false,
      },
    ],
    messages: {
      text: 'A text is written out: "{{ text }}". Take it from the catalogue of `@promenade/i18n` — `t(\'<area>.<name>\')` from `useTranslator()` — so that it exists in every language of the interface.',
    },
  },

  create(context) {
    const notation = new Set([...NOTATION_PROPERTIES, ...(context.options[0]?.notation ?? [])]);
    const sourceCode = context.sourceCode;
    /** A literal is reported once, whichever way the rule came to it. */
    const reported = new Set();

    /** @param {any} node @param {string} text */
    function report(node, text) {
      if (reported.has(node)) return;
      reported.add(node);
      const shown = text.trim().replace(/\s+/g, ' ');
      context.report({
        node,
        messageId: 'text',
        data: { text: shown.length > 60 ? `${shown.slice(0, 57)}…` : shown },
      });
    }

    /**
     * What a constant of this file was given, when it was given once.
     * @param {any} identifier
     */
    function constantBehind(identifier) {
      /** @type {import('eslint').Scope.Scope | null} */
      let scope = sourceCode.getScope(identifier);
      while (scope) {
        const variable = scope.set.get(identifier.name);
        if (variable) {
          const [definition] = variable.defs;
          if (
            variable.defs.length === 1 &&
            definition?.type === 'Variable' &&
            definition.parent?.kind === 'const' &&
            definition.node.id.type === 'Identifier'
          ) {
            return definition.node.init;
          }
          return null;
        }
        scope = scope.upper;
      }
      return null;
    }

    /**
     * Walks a value to the literals and objects it may turn out to be.
     * @param {any} node
     * @param {(found: { node: any, text: string } | { object: any }) => void} visit
     * @param {number} depth
     */
    function walk(node, visit, depth) {
      if (!node || depth > MAX_DEPTH) return;
      switch (node.type) {
        case 'Literal':
          if (typeof node.value === 'string') visit({ node, text: node.value });
          return;
        case 'TemplateLiteral':
          visit({
            node,
            text: node.quasis.map((/** @type {any} */ quasi) => quasi.value.cooked ?? '').join(' '),
          });
          for (const expression of node.expressions) walk(expression, visit, depth + 1);
          return;
        case 'ConditionalExpression':
          walk(node.consequent, visit, depth);
          walk(node.alternate, visit, depth);
          return;
        case 'LogicalExpression':
          walk(node.left, visit, depth);
          walk(node.right, visit, depth);
          return;
        case 'BinaryExpression':
          if (node.operator === '+') {
            walk(node.left, visit, depth);
            walk(node.right, visit, depth);
          }
          return;
        case 'ArrayExpression':
          for (const element of node.elements) walk(element, visit, depth);
          return;
        case 'ObjectExpression':
          visit({ object: node });
          return;
        case 'JSXExpressionContainer':
        case 'TSAsExpression':
        case 'TSNonNullExpression':
        case 'TSSatisfiesExpression':
          walk(node.expression, visit, depth);
          return;
        case 'Identifier':
          walk(constantBehind(node), visit, depth + 1);
          return;
        default:
      }
    }

    /**
     * A child of an element is always shown: any letter in it is a text.
     * @param {any} expression
     */
    function checkChild(expression) {
      walk(
        expression,
        (found) => {
          if ('object' in found) return;
          if (LETTER.test(found.text)) report(found.node, found.text);
        },
        0,
      );
    }

    /**
     * The value of a property is a text by the name of the property, or by
     * how it reads.
     * @param {string} name @param {any} value @param {number} depth
     */
    function checkProperty(name, value, depth) {
      if (depth > MAX_DEPTH) return;
      walk(
        value,
        (found) => {
          if ('object' in found) {
            for (const property of found.object.properties) {
              if (property.type !== 'Property' || property.shorthand) continue;
              const propertyName = nameOf(property.key, property.computed);
              if (propertyName !== undefined) {
                checkProperty(propertyName, property.value, depth + 1);
              }
            }
            return;
          }
          const { node, text } = found;
          if (!LETTER.test(text)) return;
          if (TEXT_PROPERTY.test(name)) {
            report(node, text);
          } else if (
            !notation.has(name) &&
            !name.startsWith('data-') &&
            (CAPITALISED_WORD.test(text) || TWO_WORDS.test(text))
          ) {
            report(node, text);
          }
        },
        depth,
      );
    }

    return {
      /** @param {any} node */
      JSXText(node) {
        if (LETTER.test(node.value)) report(node, node.value);
      },
      /** @param {any} node */
      JSXExpressionContainer(node) {
        const parent = node.parent.type;
        if (parent === 'JSXElement' || parent === 'JSXFragment') checkChild(node.expression);
      },
      /** @param {any} node */
      JSXAttribute(node) {
        if (node.name.type === 'JSXIdentifier' && node.value) {
          checkProperty(node.name.name, node.value, 0);
        }
      },
      Literal(node) {
        if (typeof node.value === 'string' && LETTER_OF_ANOTHER_SCRIPT.test(node.value)) {
          report(node, node.value);
        }
      },
      TemplateLiteral(node) {
        const text = node.quasis.map((quasi) => quasi.value.cooked ?? '').join(' ');
        if (LETTER_OF_ANOTHER_SCRIPT.test(text)) report(node, text);
      },
    };
  },
};

export default rule;
