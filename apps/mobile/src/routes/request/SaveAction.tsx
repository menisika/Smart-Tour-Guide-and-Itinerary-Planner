import { useTranslator } from '../../i18n/LocaleProvider';
import { Action } from '../../ui/controls/Action';

/**
 * What became of saving the option that is open (`EDT-6`): the action is
 * `saving` while it is kept, `saved` once it is, `failed` when the place
 * could not be written.
 */
export type SaveState = 'saving' | 'saved' | 'failed';

/**
 * The key that saves the opened option to the collection. Saved, it stays in
 * its place with its words changed, so that the person sees it took and cannot
 * save the same option twice; a failure says so on the key and lets them try
 * again.
 */
export function SaveAction({
  state,
  onSave,
}: {
  readonly state: SaveState | undefined;
  readonly onSave: () => void;
}) {
  const { t } = useTranslator();
  if (state === 'saved') {
    return <Action kind="second" icon="check" label={t('options.saved')} disabled />;
  }
  return (
    <Action
      icon="bookmark"
      label={t('options.save')}
      {...(state === 'failed' ? { value: t('options.save.failed') } : {})}
      busy={state === 'saving'}
      {...(state === 'saving' ? {} : { onPress: onSave })}
    />
  );
}
