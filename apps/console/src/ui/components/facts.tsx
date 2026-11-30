import { Fragment, type ReactNode } from 'react';

import { Icon } from '../Icon.tsx';
import { IconButton } from './controls.tsx';
import { Disc } from './marks.tsx';

/**
 * What the guide says, and where it comes from: a fact of a Dossier, the
 * line of its source, a Story as it will be heard. What the guide says is
 * set in its own face; everything about it in the console's.
 */

/** Where a fact comes from: the work, the article, its revision and licence. */
export function SourceLine({
  work,
  article,
  revision,
  licence,
  name,
}: {
  readonly work: string;
  readonly article: string;
  readonly revision: string;
  readonly licence: string;
  /** The name of the control that opens the source. */
  readonly name: string;
}) {
  return (
    <p className="cs-source">
      <Icon name="book" size="small" />
      <span>
        <b>{work}</b> · {article}
      </span>
      <span>{revision}</span>
      <span>{licence}</span>
      <IconButton icon="external" name={name} />
    </p>
  );
}

/**
 * A fact of a Dossier: one statement, numbered, with its sources, its themes
 * and what can be done to it.
 */
export function Fact({
  n,
  text,
  sources,
  tags,
  tools,
  is,
  note,
  editor,
}: {
  readonly n: number;
  readonly text: string;
  /** Lines made by `SourceLine`. */
  readonly sources: ReactNode;
  /** Its themes and marks. */
  readonly tags?: ReactNode;
  readonly tools?: ReactNode;
  /** `flagged`: an open Correction; `removed`: struck through, can be put back. */
  readonly is?: 'removed' | 'flagged' | 'editing' | 'fixed';
  /** What is said about its state. */
  readonly note?: string;
  /** The field it is edited in, in place of the text. */
  readonly editor?: ReactNode;
}) {
  return (
    <li className={`cs-fact${is === undefined ? '' : ` is-${is}`}`}>
      <Disc n={n} {...(is === 'removed' ? { is: 'off' as const } : {})} />
      <div className="cs-fact-body">
        {editor ?? <p className="cs-fact-text">{text}</p>}
        {note === undefined ? null : <p className="cs-fact-note">{note}</p>}
        {sources}
      </div>
      <div className="cs-fact-side">
        {tags === undefined ? null : <p className="cs-fact-tags">{tags}</p>}
        {tools === undefined ? null : <p className="cs-fact-tools">{tools}</p>}
      </div>
    </li>
  );
}

/** The facts of a Dossier, in their order. */
export const Facts = ({ children }: { readonly children: ReactNode }) => (
  <ol className="cs-facts">{children}</ol>
);

export interface StorySentence {
  readonly text: string;
  /** The numbers of the facts it rests on. */
  readonly facts?: readonly number[];
  /** `picked`: a listener pointed at it; `lost`: it lost its fact. */
  readonly is?: 'lost' | 'picked';
}

/**
 * A Story as it will be heard: sentences in the guide's face, each factual
 * one with the numbers of the facts it rests on.
 */
export function Story({
  sentences,
  lang,
}: {
  readonly sentences: readonly StorySentence[];
  /** The language of the Story, where it differs from the page's. */
  readonly lang?: string;
}) {
  return (
    <p className="cs-story" lang={lang}>
      {sentences.map((sentence, i) => (
        <Fragment key={i}>
          {i === 0 ? null : ' '}
          <span className={sentence.is === undefined ? undefined : `is-${sentence.is}`}>
            {sentence.text}
            {sentence.facts === undefined || sentence.facts.length === 0 ? null : (
              <sup>{sentence.facts.join(', ')}</sup>
            )}
          </span>
        </Fragment>
      ))}
    </p>
  );
}
