import { createElement } from 'react';

import { icons, type IconName } from './icons.generated.ts';

export type { IconName };

export interface IconProps {
  readonly name: IconName;
  /**
   * What a screen reader says. An icon beside words says nothing, so most
   * icons have none; an icon that stands alone is named by its control.
   */
  readonly label?: string;
  /** `small` is the icon beside a line of text. */
  readonly size?: 'regular' | 'small';
}

/**
 * One of the product's own icons: a line on a 24-unit grid that takes the
 * colour of the text around it. Its size and the weight of its line are the
 * style sheet's (`.icon`, from the tokens).
 */
export function Icon({ name, label, size = 'regular' }: IconProps) {
  const drawing = icons[name];
  return (
    <svg
      className={`icon${drawing.solid ? ' icon-solid' : ''}${size === 'small' ? ' icon-s' : ''}`}
      viewBox="0 0 24 24"
      fill={drawing.filled ? 'currentColor' : 'none'}
      stroke={drawing.solid ? 'none' : 'currentColor'}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...(label === undefined ? { 'aria-hidden': true } : { role: 'img', 'aria-label': label })}
    >
      {drawing.shapes.map((shape, index) =>
        createElement(
          shape.tag,
          { key: index, ...shape.attrs },
          'text' in shape ? shape.text : undefined,
        ),
      )}
    </svg>
  );
}
