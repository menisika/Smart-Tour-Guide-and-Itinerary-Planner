import { ComponentsPage } from '../ui/page/ComponentsPage';
import { shellPageMetadata } from '../web/page-metadata';

export const generateMetadata = shellPageMetadata();

/**
 * The components page of the design system in code (`S1.0-07`): every component
 * in every state, to be set beside `design/system/`.
 */
export default function ComponentsRoute() {
  return <ComponentsPage />;
}
