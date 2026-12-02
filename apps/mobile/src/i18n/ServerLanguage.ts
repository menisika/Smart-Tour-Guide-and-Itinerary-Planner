import { createContext } from 'react';

/**
 * The language the server renders this page in, handed down from the root of
 * the document (`app/+html.tsx`) to the application inside it. `null`
 * everywhere else: on a phone, and in a browser, where the page itself says
 * its language in `lang`.
 */
export const ServerLanguageContext = createContext<string | null>(null);
