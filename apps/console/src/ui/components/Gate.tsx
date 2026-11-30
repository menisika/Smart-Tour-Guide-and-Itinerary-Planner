import type { ReactNode } from 'react';

import { Icon } from '../Icon.tsx';
import type { IconName } from '../icons.generated.ts';
import { Heading, type HeadingLevel } from './Heading.tsx';
import { Brand } from './shell.tsx';

/**
 * What stands in place of the console when one is not let in, or cannot go
 * on: the lockup with the word "console", one thing said plainly, what can be
 * done about it, and under the card what is recorded. Nothing of the console
 * is shown.
 */
export function Gate({
  brand,
  word,
  icon,
  title,
  text,
  children,
  foot,
  note,
  is,
  level = 1,
  landmark = true,
}: {
  /** The name of the product, said for its lockup. */
  readonly brand: string;
  /** The word for "console", beside the lockup. */
  readonly word: string;
  readonly icon?: IconName;
  readonly title: string;
  readonly text?: string;
  /** The fields and the actions of the card. */
  readonly children?: ReactNode;
  /** Actions side by side under the card's body. */
  readonly foot?: ReactNode;
  /** What is recorded, under the card. */
  readonly note?: string;
  /** A refusal: a red outline and a lock, with its own words. */
  readonly is?: 'stop';
  readonly level?: HeadingLevel;
  /** Whether the card is the main landmark of the document; one drawn inside another page is not. */
  readonly landmark?: boolean;
}) {
  const Card = landmark ? 'main' : 'section';
  return (
    <div className="cs cs-gate">
      <Card className={`cs-gate-card${is === undefined ? '' : ` is-${is}`}`}>
        <Brand name={brand} word={word} />
        {icon === undefined ? null : (
          <span className="cs-gate-icon">
            <Icon name={icon} />
          </span>
        )}
        <Heading level={level}>{title}</Heading>
        {text === undefined ? null : <p className="cs-gate-text">{text}</p>}
        {children === undefined ? null : <div className="cs-gate-body">{children}</div>}
        {foot === undefined ? null : <div className="cs-actions">{foot}</div>}
      </Card>
      {note === undefined ? null : <p className="cs-gate-note">{note}</p>}
    </div>
  );
}
