import type { ConsolePlace } from '@promenade/contracts';

import { useTranslator } from '../../i18n/InterfaceLanguage.tsx';
import { provenanceOf } from './words.ts';

/**
 * Where a value came from and when it was last checked (`PLC-1`; acceptance
 * of §4.3): the Source with its licence, or the Curator or the rule that set
 * it, over the day it was last confirmed. A value edited and not saved yet
 * says so instead.
 */
export function From({
  place,
  attribute,
  me,
  edited = false,
}: {
  readonly place: ConsolePlace;
  readonly attribute: string;
  readonly me: string | null;
  readonly edited?: boolean;
}) {
  const translator = useTranslator();
  const held = place.attributes[attribute];
  if (edited) {
    return (
      <span className="cs-from">
        <b>{translator.t('console.from.you')}</b>
        <small>{translator.t('console.from.unsaved')}</small>
      </span>
    );
  }
  const said = provenanceOf(translator, held?.setBy ?? null, held?.confirmedBy ?? null, me);
  return (
    <span className="cs-from" title={said.said}>
      <b>{said.who}</b>
      {said.when === null ? null : <small>{said.when}</small>}
    </span>
  );
}
