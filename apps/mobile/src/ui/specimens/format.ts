import type { Locale } from '@promenade/i18n';

/**
 * How the specimens write a distance, a duration and a time — as the mockups
 * do (design/directions/shared/data.js). The product's own formatting arrives
 * with the screens that need it; this is for the components page.
 */
export const NBSP = ' ';

export const format = {
  distance(metres: number, lang: Locale): string {
    if (metres < 1000) return `${metres}${NBSP}${lang === 'ru' ? 'м' : 'm'}`;
    const km = (metres / 1000).toFixed(1);
    return lang === 'ru' ? `${km.replace('.', ',')}${NBSP}км` : `${km}${NBSP}km`;
  },
  duration(minutes: number, lang: Locale): string {
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    const hour = lang === 'ru' ? 'ч' : 'h';
    const min = lang === 'ru' ? 'мин' : 'min';
    if (h === 0) return `${m}${NBSP}${min}`;
    if (m === 0) return `${h}${NBSP}${hour}`;
    return `${h}${NBSP}${hour} ${m}${NBSP}${min}`;
  },
  /** Seconds as m:ss. */
  playback(seconds: number): string {
    const s = Math.round(seconds);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  },
  /** A clock time some minutes later: "14:00" and 13 give "14:13". */
  clockPlus(clock: string, minutes: number): string {
    const [h = 0, m = 0] = clock.split(':').map(Number);
    const total = h * 60 + m + minutes;
    return `${String(Math.floor(total / 60) % 24).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
  },
};
