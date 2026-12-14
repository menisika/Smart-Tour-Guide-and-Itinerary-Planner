import type { InternalRole } from '@promenade/contracts';

import { useTranslator } from '../../i18n/InterfaceLanguage.tsx';
import { Centred, State } from '../../ui/components/layout.tsx';
import { ROLE_AS_KEYS } from './words.ts';

/**
 * A section the person's roles do not open (`console-sign-in--wrongrole`,
 * D-05): the API refused the section's request and logged it; the console
 * says which role is needed, which the person holds, and when the attempt
 * was recorded. Nothing of the section is shown.
 */
export function NeedsRole({
  roles,
  at,
}: {
  readonly roles: readonly InternalRole[];
  readonly at: Date;
}) {
  const translator = useTranslator();
  const { t } = translator;
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const held = roles.map((role) => t(ROLE_AS_KEYS[role])).join(', ');
  return (
    <Centred>
      <State
        icon="lock"
        is="error"
        title={t('console.wrong-role.title')}
        text={t('console.wrong-role.text', {
          role: held,
          when: translator.dateTime(at, zone, 'short'),
        })}
      />
    </Centred>
  );
}
