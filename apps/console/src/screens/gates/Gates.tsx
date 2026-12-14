import { useTranslator } from '../../i18n/InterfaceLanguage.tsx';
import { publicWebOrigin } from '../../session/firebase-config.ts';
import type { SignedInPerson } from '../../session/firebase-sdk.ts';
import { Icon } from '../../ui/Icon.tsx';
import { Button } from '../../ui/components/controls.tsx';
import { Details } from '../../ui/components/forms.tsx';
import { Gate } from '../../ui/components/Gate.tsx';
import { Notice } from '../../ui/components/records.tsx';

/**
 * What stands in place of the console before it opens (`console-sign-in`,
 * D-05): the sign-in, a wait, a refusal of a person with no internal role,
 * a server that does not answer. Nothing of the base is shown on any of them.
 */

export function SignInGate({
  failed,
  onSignIn,
  busy,
}: {
  readonly failed: boolean;
  readonly onSignIn: () => void;
  readonly busy: boolean;
}) {
  const { t } = useTranslator();
  return (
    <Gate
      brand={t('console.brand')}
      word={t('console.word')}
      title={t('console.sign-in.title')}
      text={t('console.sign-in.text')}
      note={t('console.sign-in.note')}
    >
      {failed ? <Notice is="warn" lead={t('console.sign-in.failed')} /> : null}
      <Button label={t('console.sign-in.google')} kind="main" busy={busy} onClick={onSignIn} />
    </Gate>
  );
}

export function WaitGate({ words }: { readonly words: string }) {
  const { t } = useTranslator();
  return (
    <Gate brand={t('console.brand')} word={t('console.word')} title={words}>
      <p className="cs-gate-wait" role="status">
        <i className="tt-spinner" aria-hidden="true" />
      </p>
    </Gate>
  );
}

export function UnconfiguredGate() {
  const { t } = useTranslator();
  return (
    <Gate
      brand={t('console.brand')}
      word={t('console.word')}
      icon="alert"
      title={t('console.unconfigured.title')}
      text={t('console.unconfigured.text')}
    />
  );
}

export function RefusedGate({
  person,
  at,
  onSignOut,
}: {
  readonly person: SignedInPerson;
  readonly at: Date;
  readonly onSignOut: () => void;
}) {
  const translator = useTranslator();
  const { t } = translator;
  const product = publicWebOrigin();
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return (
    <Gate
      brand={t('console.brand')}
      word={t('console.word')}
      icon="lock"
      is="stop"
      title={t('console.refused.title')}
      text={t('console.refused.text', { account: person.address ?? person.name })}
      note={t('console.refused.note')}
      foot={
        <>
          <Button label={t('console.me.sign-out')} icon="signOut" onClick={onSignOut} />
          {product === null ? null : (
            <a className="cs-btn is-quiet" href={product}>
              <Icon name="external" size="small" />
              <span>{t('console.refused.open-product')}</span>
            </a>
          )}
        </>
      }
    >
      <Details
        items={[
          { label: t('console.refused.when'), value: translator.dateTime(at, zone, 'short') },
          { label: t('console.refused.recorded'), value: t('console.refused.recorded-value') },
          { label: t('console.refused.granted-by'), value: t('console.role.administrator') },
        ]}
      />
    </Gate>
  );
}

export function UnreachableGate({
  onRetry,
  onSignOut,
}: {
  readonly onRetry: () => void;
  readonly onSignOut: () => void;
}) {
  const { t } = useTranslator();
  return (
    <Gate
      brand={t('console.brand')}
      word={t('console.word')}
      icon="noNetwork"
      title={t('console.unreachable.title')}
      text={t('console.unreachable.text')}
      foot={
        <>
          <Button label={t('console.try-again')} kind="main" icon="reload" onClick={onRetry} />
          <Button
            label={t('console.me.sign-out')}
            icon="signOut"
            kind="quiet"
            onClick={onSignOut}
          />
        </>
      }
    />
  );
}
