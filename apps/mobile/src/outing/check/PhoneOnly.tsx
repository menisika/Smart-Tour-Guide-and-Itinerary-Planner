import { ScrollView, View } from 'react-native';

import { useTranslator } from '../../i18n/LocaleProvider';
import { PageColumn, ROOT_TOP } from '../../profile/PageColumn';
import { Heading } from '../../ui/layout/Heading';
import { StateView } from '../../ui/states/StateView';
import { useTheme } from '../../ui/theme/theme';

/** What a page of the device check shows in a browser: that it runs in the application on a phone. */
export function PhoneOnly() {
  const theme = useTheme();
  const { space } = theme;
  const { t } = useTranslator();
  return (
    <PageColumn>
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: space[20], paddingBottom: space[24] }}
      >
        <View style={{ height: theme.system === 'web' ? space[24] : ROOT_TOP }} />
        <View role="main" aria-label={t('check.title')}>
          <Heading title={t('check.title')} />
          <StateView icon="walk" title={t('check.phoneOnly')} text={t('check.phoneOnly.note')} />
        </View>
      </ScrollView>
    </PageColumn>
  );
}
