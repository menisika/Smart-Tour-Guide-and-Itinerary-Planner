/**
 * @fileoverview Screens take colour, type and spacing from the tokens of the
 * design system and from nowhere else (work package F-12, `NFR-24`).
 *
 * `design/system/tokens.json` is the one place a colour, a size of text or a
 * distance is written; the applications read it through the theme. A value
 * written out in a screen would not follow a change of a token, would not
 * change with the theme, and would not have been checked for contrast.
 *
 * What it reports:
 *  - a colour written out anywhere in a string: `#19d36b`, `rgb(…)`, `hsl(…)`
 *    and the other colour functions of CSS;
 *  - the name of a CSS colour as the value of a colour property: `color:
 *    'white'`, `<Path stroke="black" />`;
 *  - a literal as the value of a property of type: `fontSize`, `lineHeight`,
 *    `letterSpacing`, `fontFamily`, `fontWeight`;
 *  - a literal other than zero as the value of a property of spacing: the
 *    paddings, the margins and the gaps.
 *
 * A value is followed through `a ? b : c`, `a && b`, `a ?? b`, a unary minus,
 * a template and an array, so it cannot be hidden one step away.
 *
 * What it allows: `transparent`, `currentColor`, `inherit` and `none`, which
 * name no colour; zero and `auto` for spacing; and any expression that is not
 * a literal — which is how a token arrives. The measures of one component
 * that belong to no scale — the side of a drawing, the width of a line — are
 * not its business.
 */

const COLOUR_IN_TEXT =
  /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![0-9a-z_-])|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(/i;

const NOT_A_COLOUR = new Set([
  'transparent',
  'currentcolor',
  'inherit',
  'none',
  'initial',
  'unset',
]);

/** The named colours of CSS Color Module Level 4. */
const NAMED_COLOURS = new Set(
  `aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet
  brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue
  darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange
  darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise
  darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia
  gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo
  ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan
  lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue
  lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon
  mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue
  mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin
  navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen
  paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red
  rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue
  slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white
  whitesmoke yellow yellowgreen`.split(/\s+/),
);

const COLOUR_PROPERTIES = new Set([
  'color',
  'backgroundColor',
  'borderColor',
  'borderTopColor',
  'borderRightColor',
  'borderBottomColor',
  'borderLeftColor',
  'borderStartColor',
  'borderEndColor',
  'borderBlockColor',
  'borderBlockStartColor',
  'borderBlockEndColor',
  'borderInlineColor',
  'borderInlineStartColor',
  'borderInlineEndColor',
  'outlineColor',
  'tintColor',
  'shadowColor',
  'textShadowColor',
  'textDecorationColor',
  'overlayColor',
  'caretColor',
  'accentColor',
  'placeholderTextColor',
  'selectionColor',
  'underlineColorAndroid',
  'fill',
  'stroke',
  'stopColor',
  'floodColor',
  'lightingColor',
]);

const TYPE_PROPERTIES = new Set([
  'fontSize',
  'lineHeight',
  'letterSpacing',
  'fontFamily',
  'fontWeight',
]);

const SPACING_PROPERTIES = new Set([
  'padding',
  'paddingTop',
  'paddingRight',
  'paddingBottom',
  'paddingLeft',
  'paddingStart',
  'paddingEnd',
  'paddingHorizontal',
  'paddingVertical',
  'paddingBlock',
  'paddingBlockStart',
  'paddingBlockEnd',
  'paddingInline',
  'paddingInlineStart',
  'paddingInlineEnd',
  'margin',
  'marginTop',
  'marginRight',
  'marginBottom',
  'marginLeft',
  'marginStart',
  'marginEnd',
  'marginHorizontal',
  'marginVertical',
  'marginBlock',
  'marginBlockStart',
  'marginBlockEnd',
  'marginInline',
  'marginInlineStart',
  'marginInlineEnd',
  'gap',
  'rowGap',
  'columnGap',
]);

/** Zero in any spelling, and what lets the layout decide. */
const NO_DISTANCE = /^(?:auto|0(?:px|pt|em|rem|%)?)$/i;

/** @param {import('estree').Node | null | undefined} key @param {boolean} computed */
function nameOf(key, computed) {
  if (!key) return undefined;
  if (key.type === 'Identifier' && !computed) return key.name;
  if (key.type === 'Literal' && typeof key.value === 'string') return key.value;
  return undefined;
}

/**
 * The literals a value may turn out to be: the value itself, or what stands
 * behind a condition, a fallback, a minus, a template or an array.
 * @param {any} node
 * @returns {{ node: any, value: string | number }[]}
 */
function literalsOf(node) {
  if (!node) return [];
  switch (node.type) {
    case 'Literal':
      return typeof node.value === 'string' || typeof node.value === 'number'
        ? [{ node, value: node.value }]
        : [];
    case 'TemplateLiteral':
      return node.expressions.length === 0
        ? [{ node, value: node.quasis.map((/** @type {any} */ q) => q.value.cooked).join('') }]
        : [];
    case 'UnaryExpression':
      return node.argument.type === 'Literal' && typeof node.argument.value === 'number'
        ? [{ node, value: node.operator === '-' ? -node.argument.value : node.argument.value }]
        : [];
    case 'ConditionalExpression':
      return [...literalsOf(node.consequent), ...literalsOf(node.alternate)];
    case 'LogicalExpression':
      return [...literalsOf(node.left), ...literalsOf(node.right)];
    case 'ArrayExpression':
      return node.elements.flatMap(literalsOf);
    case 'JSXExpressionContainer':
      return literalsOf(node.expression);
    case 'TSAsExpression':
    case 'TSNonNullExpression':
    case 'TSSatisfiesExpression':
      return literalsOf(node.expression);
    default:
      return [];
  }
}

/** @type {import('eslint').Rule.RuleModule} */
const rule = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Take colour, type and spacing from the tokens of the design system, never from a value written out (F-12).',
    },
    schema: [],
    messages: {
      colour:
        'A colour is written out: {{ value }}. Take it from the tokens — `theme.color.<role>` in the application, `var(--<role>)` in the console.',
      type: '`{{ property }}` is written out. Type comes from the type scale of the tokens: `theme.text(<role>)`, or `<Txt type="<role>">`.',
      spacing:
        '`{{ property }}` is written out as {{ value }}. A distance is a step of the tokens: `theme.space[<step>]`.',
    },
  },

  create(context) {
    /** @param {string} property @param {any} valueNode */
    function checkProperty(property, valueNode) {
      const colour = COLOUR_PROPERTIES.has(property);
      const type = TYPE_PROPERTIES.has(property);
      const spacing = SPACING_PROPERTIES.has(property);
      if (!colour && !type && !spacing) return;

      for (const { node, value } of literalsOf(valueNode)) {
        if (colour) {
          // A colour written as `#…` or `rgb(…)` is reported once, by the check of every string.
          if (
            typeof value === 'string' &&
            NAMED_COLOURS.has(value.trim().toLowerCase()) &&
            !NOT_A_COLOUR.has(value.trim().toLowerCase())
          ) {
            context.report({ node, messageId: 'colour', data: { value } });
          }
        } else if (type) {
          context.report({ node, messageId: 'type', data: { property } });
        } else if (
          typeof value === 'number' ? value !== 0 : !NO_DISTANCE.test(String(value).trim())
        ) {
          context.report({
            node,
            messageId: 'spacing',
            data: { property, value: String(value) },
          });
        }
      }
    }

    /** @param {any} node @param {string} text */
    function checkText(node, text) {
      const found = COLOUR_IN_TEXT.exec(text);
      if (found) context.report({ node, messageId: 'colour', data: { value: found[0] } });
    }

    return {
      Literal(node) {
        if (typeof node.value === 'string') checkText(node, node.value);
      },
      TemplateElement(node) {
        checkText(node, node.value.cooked ?? node.value.raw);
      },
      Property(node) {
        // `{ padding }` and a pattern of destructuring name no value.
        if (node.parent.type !== 'ObjectExpression' || node.shorthand) return;
        const name = nameOf(node.key, node.computed);
        if (name !== undefined) checkProperty(name, node.value);
      },
      /** @param {any} node */
      JSXAttribute(node) {
        if (node.name.type === 'JSXIdentifier' && node.value) {
          checkProperty(node.name.name, node.value);
        }
      },
    };
  },
};

export default rule;
