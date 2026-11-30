import { ComponentsPage } from '../ui/page/ComponentsPage';
import { shellPageMetadata } from '../web/page-metadata';

export const generateMetadata = shellPageMetadata();

/**
 * The components page of the design system in code (`F-12`): every component
 * in every state, to be set beside `design/system/`.
 */
export default function ComponentsRoute() {
  return <ComponentsPage />;
}
