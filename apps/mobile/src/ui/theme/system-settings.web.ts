import { useEffect, useState } from 'react';

/**
 * What a browser says about one of its accessibility settings. It is `false`
 * on the server and in the first render, so that the page the server sent and
 * the page the browser builds are the same; the answer arrives right after.
 */
function useMediaQuery(query: string): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    // A browser without media queries in scripts has no such setting to report.
    if (typeof window.matchMedia !== 'function') return undefined;
    const media = window.matchMedia(query);
    const update = () => {
      setOn(media.matches);
    };
    update();
    media.addEventListener('change', update);
    return () => {
      media.removeEventListener('change', update);
    };
  }, [query]);
  return on;
}

/** The person asked the system for less transparency: glass becomes solid. */
export const useReduceTransparency = () => useMediaQuery('(prefers-reduced-transparency: reduce)');

/** The person asked the system for less motion: nothing glides and nothing loops. */
export const useReduceMotion = () => useMediaQuery('(prefers-reduced-motion: reduce)');
