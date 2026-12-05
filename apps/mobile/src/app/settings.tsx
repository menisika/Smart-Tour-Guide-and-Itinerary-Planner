import { SettingsScreen } from '../screens/SettingsScreen';
import { shellPageMetadata } from '../web/page-metadata';
import { PageTitle } from '../web/PageTitle';

export const generateMetadata = shellPageMetadata('settings.title');

export default function SettingsRoute() {
  return (
    <>
      <PageTitle titleKey="settings.title" />
      <SettingsScreen />
    </>
  );
}
