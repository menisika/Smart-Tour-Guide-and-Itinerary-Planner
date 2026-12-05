import { OutingScreen } from '../../screens/OutingScreen';
import { shellPageMetadata } from '../../web/page-metadata';
import { PageTitle } from '../../web/PageTitle';

export const generateMetadata = shellPageMetadata('outing.title');

export default function OutingRoute() {
  return (
    <>
      <PageTitle titleKey="outing.title" />
      <OutingScreen />
    </>
  );
}
