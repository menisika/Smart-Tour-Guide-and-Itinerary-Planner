import { supportedLocales, type Locale } from '@promenade/i18n';
import { useState } from 'react';

import { listed, specimenById, type ListedSpecimen } from './specimens/index.ts';
import './styles/fonts.css';
import './tokens.generated.css';
import './styles/console.css';
import './styles/page.css';

const WORDS = {
  ru: {
    title: 'Компоненты консоли',
    lead: 'Каждый компонент консоли из дизайн-системы в коде: в светлой и тёмной теме, на русском и английском. Страницу сравнивают с design/system.',
    language: 'Язык',
    missing: 'Этого компонента в коде ещё нет.',
    theme: { light: 'светлая', dark: 'тёмная' },
  },
  en: {
    title: 'Components of the console',
    lead: 'Every component of the console from the design system in code: in light and dark, in Russian and English. The page is set beside design/system.',
    language: 'Language',
    missing: 'This component is not in code yet.',
    theme: { light: 'light', dark: 'dark' },
  },
} as const;

const LANGUAGE_NAMES: Record<Locale, string> = { ru: 'Русский', en: 'English' };
const THEMES = ['light', 'dark'] as const;
/** The width of a desk the console is drawn at (design/screens/README.md, "The console"). */
const DESK = 1440;

function Stages({ specimen, lang }: { readonly specimen: ListedSpecimen; readonly lang: Locale }) {
  const t = WORDS[lang];
  const code = specimenById.get(specimen.id);
  if (code === undefined) {
    return (
      <p className="cp-missing" role="alert">
        {t.missing}
      </p>
    );
  }
  return THEMES.map((theme) => (
    <div key={theme}>
      <p className="cp-theme">{t.theme[theme]}</p>
      <div
        className="cp-stage"
        tabIndex={0}
        role="group"
        aria-label={`${specimen.title}, ${theme}`}
      >
        <div
          data-theme={theme}
          lang={lang}
          style={{ width: specimen.wide ?? DESK, minHeight: specimen.height }}
        >
          {code.render({ lang, theme })}
        </div>
      </div>
    </div>
  ));
}

/**
 * Every component of the console in every state, in both languages and in
 * light and dark, to be set beside `design/system/` (`pnpm design`). The
 * titles and the notes are the design system's own. Open it at `#components`.
 */
export function ComponentsPage({ initialLang = 'ru' }: { readonly initialLang?: Locale }) {
  const [lang, setLang] = useState<Locale>(initialLang);
  const t = WORDS[lang];

  return (
    <main className="cp" lang={lang}>
      <header className="cp-head">
        <h1>{t.title}</h1>
        <p>{t.lead}</p>
        <div className="cp-switches">
          <fieldset className="cp-switch">
            <legend>{t.language}</legend>
            <div role="radiogroup" aria-label={t.language}>
              {supportedLocales.map((code) => (
                <button
                  key={code}
                  type="button"
                  role="radio"
                  aria-checked={code === lang}
                  lang={code}
                  onClick={() => {
                    setLang(code);
                  }}
                >
                  {LANGUAGE_NAMES[code]}
                </button>
              ))}
            </div>
          </fieldset>
        </div>
      </header>

      {listed.map((specimen) => (
        <section
          key={specimen.id}
          className="cp-specimen"
          aria-labelledby={`cp-${specimen.id}`}
          data-specimen={specimen.id}
        >
          <h2 id={`cp-${specimen.id}`} lang="en">
            {specimen.title}
          </h2>
          <p lang="en">{specimen.note}</p>
          <Stages specimen={specimen} lang={lang} />
        </section>
      ))}
    </main>
  );
}
