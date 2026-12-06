import { Link } from 'expo-router';
import { ScrollView, View } from 'react-native';

import { useTranslator } from '../i18n/LocaleProvider';
import { PageColumn, ROOT_TOP } from '../profile/PageColumn';
import { Action } from '../ui/controls/Action';
import { Heading } from '../ui/layout/Heading';
import { StateView } from '../ui/states/StateView';
import { useTheme } from '../ui/theme/theme';

/**
 * The Outing under way. Until there is one — the screen of an Outing comes
 * with `S1.6-03` — it says so as a state of the design system, and leads to
 * the map, where a Route is planned.
 */
export function OutingScreen() {
  const theme = useTheme();
  const { space } = theme;
  const { t } = useTranslator();
  return (
    <PageColumn>
      <ScrollView
        contentContainerStyle={{
          paddingHorizontal: theme.system === 'android' ? space[16] : space[20],
          paddingBottom: space[24],
        }}
      >
        <View style={{ height: theme.system === 'web' ? space[24] : ROOT_TOP }} />
        <View role="main" aria-label={t('outing.title')}>
          <Heading title={t('outing.title')} />
          <StateView
            icon="walk"
            title={t('outing.none')}
            text={t('outing.none.note')}
            actions={
              <Link href="/" asChild>
                <Action icon="route" label={t('outing.plan')} />
              </Link>
            }
          />
        </View>
      </ScrollView>
    </PageColumn>
  );
}
