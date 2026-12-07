import { View } from 'react-native';

import { useTranslator } from '../i18n/LocaleProvider';
import { RequestScreen, type RequestScreenProps } from '../routes/request/RequestScreen';
import { Txt } from '../ui/base/Txt';

/**
 * The first section of the application: a Route is asked for here and its
 * options are looked at (S1.1-09). The Routes a person keeps have a section of
 * their own, the collection (S1.2-02).
 *
 * The approved screen has no title in sight — the map and the form say what
 * it is — so the first-level heading of the page is there for a screen reader
 * and for whoever reads the page as text, and takes no room.
 */
export function RoutesScreen(props: RequestScreenProps) {
  const { t } = useTranslator();
  return (
    <View role="main" aria-label={t('shell.plan.title')} style={{ flex: 1 }}>
      <Txt
        role="heading"
        aria-level={1}
        numberOfLines={1}
        style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', opacity: 0 }}
      >
        {t('shell.plan.title')}
      </Txt>
      <RequestScreen {...props} />
    </View>
  );
}
