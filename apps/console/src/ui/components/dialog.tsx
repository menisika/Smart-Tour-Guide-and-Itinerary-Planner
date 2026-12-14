import { type ReactNode, useEffect, useId, useRef } from 'react';

import { Icon } from '../Icon.tsx';
import type { IconName } from '../icons.generated.ts';
import { Heading } from './Heading.tsx';

/**
 * A question that stops the work until it is answered: before a merge, a
 * split, hiding a Place, or leaving unsaved edits (`docs/ui-rules.md`, 5.3).
 * It is the browser's own modal dialog: focus moves into it and stays there,
 * Escape and the cross answer "no", and focus goes back where it was.
 */
export function Confirm({
  open,
  icon,
  title,
  text,
  yes,
  no,
  danger = false,
  close,
  onYes,
  onNo,
}: {
  readonly open: boolean;
  readonly icon?: IconName;
  readonly title: string;
  readonly text?: ReactNode;
  /** The words of the two answers. */
  readonly yes: string;
  readonly no: string;
  /** "Yes" removes, hides or leaves something behind. */
  readonly danger?: boolean;
  /** What a screen reader calls the cross. */
  readonly close: string;
  readonly onYes: () => void;
  readonly onNo: () => void;
}) {
  const dialog = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();
  const textId = useId();

  useEffect(() => {
    const element = dialog.current;
    if (element === null) return;
    if (open && !element.open) element.showModal();
    if (!open && element.open) element.close();
  }, [open]);

  return (
    <dialog
      ref={dialog}
      className="cs-dialog"
      aria-labelledby={titleId}
      aria-describedby={text === undefined ? undefined : textId}
      onCancel={(event) => {
        event.preventDefault();
        onNo();
      }}
    >
      <header>
        {icon === undefined ? null : (
          <span className="cs-dialog-icon">
            <Icon name={icon} />
          </span>
        )}
        <Heading level={2} id={titleId}>
          {title}
        </Heading>
        <button type="button" className="cs-icon-btn" aria-label={close} onClick={onNo}>
          <Icon name="close" size="small" />
        </button>
      </header>
      {text === undefined ? null : (
        <div id={textId} className="cs-dialog-text">
          {text}
        </div>
      )}
      <footer className="cs-actions">
        <button type="button" className="cs-btn is-quiet" onClick={onNo}>
          <span>{no}</span>
        </button>
        <button
          type="button"
          className={`cs-btn ${danger ? 'is-danger' : 'is-main'}`}
          onClick={onYes}
        >
          <span>{yes}</span>
        </button>
      </footer>
    </dialog>
  );
}
