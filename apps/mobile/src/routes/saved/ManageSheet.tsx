import { MAX_ROUTE_NAME_LENGTH } from '@promenade/contracts';
import { useState } from 'react';
import { View } from 'react-native';

import { useTranslator } from '../../i18n/LocaleProvider';
import { Txt } from '../../ui/base/Txt';
import { Action } from '../../ui/controls/Action';
import { Field } from '../../ui/controls/Field';
import { Over } from '../../ui/layout/Over';
import { useTheme } from '../../ui/theme/theme';
import { nameFromText } from '../collection';

/**
 * What can be done with a saved Route as a whole (`EDT-6`; the approved
 * screen `routes--manage`): give it a name, and delete it — its versions and
 * the Outings walked along it stay. Deleting cannot be undone, so the sheet
 * asks first (ui-rules 5.3): a second step, where the way out keeps the Route.
 */
export function ManageSheet({
  name,
  shownName,
  onRename,
  onDelete,
  onClose,
}: {
  /** The name the person gave the Route; `null` when it has none. */
  readonly name: string | null;
  /** What the Route is called where it has no name of its own, shown as the hint. */
  readonly shownName: string;
  readonly onRename: (name: string | null) => void;
  readonly onDelete: () => void;
  readonly onClose: () => void;
}) {
  const { t } = useTranslator();
  const { space } = useTheme();
  const [text, setText] = useState(name ?? '');
  const [asking, setAsking] = useState(false);
  // The field wraps its lines; a line break typed into it is a space of the one line a name is.
  const parsed = nameFromText(text.replace(/\s*[\r\n]+\s*/g, ' '));
  const wrong = parsed.kind === 'invalid';

  if (asking) {
    // A sheet of its own, so that the focus of a keyboard moves into the question.
    return (
      <Over
        key="ask"
        label={t('routes.delete.ask')}
        title={t('routes.delete.ask')}
        note={t('routes.delete.ask.note')}
        closeLabel={t('routes.close')}
        onClose={onClose}
      >
        <View style={{ gap: space[4], paddingTop: space[8] }}>
          <Action icon="trash" kind="danger" label={t('routes.delete')} onPress={onDelete} />
          <Action
            kind="plain"
            label={t('routes.delete.keep')}
            onPress={() => {
              setAsking(false);
            }}
          />
        </View>
      </Over>
    );
  }

  return (
    <Over
      key="manage"
      label={t('routes.manage')}
      title={t('routes.manage')}
      closeLabel={t('routes.close')}
      onClose={onClose}
    >
      <View style={{ gap: space[12] }}>
        <Field
          name={t('routes.name')}
          value={text}
          hint={shownName}
          wrong={wrong}
          {...(wrong ? { note: t('routes.name.tooLong', { count: MAX_ROUTE_NAME_LENGTH }) } : {})}
          icon="edit"
          onChangeText={setText}
        />
        <Action
          icon="check"
          label={t('routes.name.save')}
          disabled={parsed.kind === 'invalid' || parsed.name === name}
          onPress={() => {
            if (parsed.kind === 'name') onRename(parsed.name);
          }}
        />
        <Action
          icon="trash"
          kind="plainDanger"
          label={t('routes.delete')}
          onPress={() => {
            setAsking(true);
          }}
        />
        <Txt type="caption" tone="ink2" style={{ textAlign: 'center' }}>
          {t('routes.delete.note')}
        </Txt>
      </View>
    </Over>
  );
}
