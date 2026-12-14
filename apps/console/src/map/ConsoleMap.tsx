import type { Boundary, GeoPoint } from '@promenade/contracts';

import type { MapScene, MapTip, MapTool } from './scene.ts';
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';

import { useTranslator } from '../i18n/InterfaceLanguage.tsx';
import { IconButton } from '../ui/components/controls.tsx';

export {
  type MapDot,
  type MapMark,
  type MapScene,
  type MapTip,
  type MapTool,
  POINT_TOOLS,
} from './scene.ts';

export interface ConsoleMapProps {
  /** What a screen reader calls the map. */
  readonly label: string;
  readonly archiveUrl: string | null;
  /** The language of the names on the map. */
  readonly language: string;
  readonly scene: MapScene;
  /** What the frame holds at the start: the boundary of a city, or the Place. */
  readonly frame: readonly GeoPoint[];
  readonly tool?: MapTool;
  /** A point put with a tool of points. */
  readonly onPoint?: (tool: MapTool, point: GeoPoint) => void;
  /** A boundary drawn or moved; terra-draw keeps a polygon a feature, so a MultiPolygon is several. */
  readonly onBoundary?: (boundary: Boundary) => void;
  /** A drawing the tool refused: a boundary that crosses itself. */
  readonly onRefused?: () => void;
  /** Escape: the tool in use is left. */
  readonly onCancel?: () => void;
  /** A dot or a mark chosen. */
  readonly onChoose?: (id: string) => void;
  /** The map could not be drawn: no WebGL, no style. */
  readonly onFailed?: () => void;
  /**
   * What the keyboard is told when it reaches a dot — the name, and that
   * Enter opens it —, and when none is near the middle of the map.
   */
  readonly sayDot?: (name: string | null) => string;
}

type Engine = typeof import('./engine.ts');

/**
 * The map of the console: MapLibre GL JS over the city version's archive of
 * PMTiles, with the attribution of OpenStreetMap in sight (ADR-0008,
 * points 2, 3 and 6), and the drawing of boundaries by terra-draw (the
 * owner's decision of 13 December 2026). The renderer is loaded only when a
 * map is on the page.
 */
/** The theme of the page, which `main.tsx` keeps in step with the system's. */
function subscribeToTheme(listener: () => void) {
  const observer = new MutationObserver(listener);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  return () => {
    observer.disconnect();
  };
}
const themeNow = () => (document.documentElement.dataset['theme'] === 'dark' ? 'dark' : 'light');

export function ConsoleMap(props: ConsoleMapProps) {
  const scheme = useSyncExternalStore(subscribeToTheme, themeNow);
  const container = useRef<HTMLDivElement | null>(null);
  const engine = useRef<Awaited<ReturnType<Engine['startMap']>> | null>(null);
  const latest = useRef(props);
  useLayoutEffect(() => {
    latest.current = props;
  });
  const [drawn, setDrawn] = useState(false);
  const [tip, setTip] = useState<MapTip | null>(null);
  const [keyboard, setKeyboard] = useState(false);

  useEffect(() => {
    const element = container.current;
    if (element === null) return;
    let stopped = false;
    void import('./engine.ts')
      .then(async ({ startMap }) => {
        const started = await startMap({
          container: element,
          archiveUrl: props.archiveUrl,
          language: props.language,
          scheme,
          frame: props.frame,
          events: {
            point: (tool, point) => latest.current.onPoint?.(tool, point),
            boundary: (boundary) => latest.current.onBoundary?.(boundary),
            refused: () => latest.current.onRefused?.(),
            cancel: () => latest.current.onCancel?.(),
            choose: (id) => latest.current.onChoose?.(id),
            drawn: () => {
              setDrawn(true);
            },
            tip: (next) => {
              setTip(next);
            },
          },
        });
        if (stopped) {
          started.remove();
          return;
        }
        engine.current = started;
        started.show(latest.current.scene);
        started.use(latest.current.tool ?? 'look', latest.current.scene.boundary ?? null);
      })
      .catch(() => {
        if (!stopped) latest.current.onFailed?.();
      });
    return () => {
      stopped = true;
      engine.current?.remove();
      engine.current = null;
      // The name over a dot belongs to the map it was found on.
      setTip(null);
    };
    // The map is made once per archive, language and theme; the scene and the tool follow below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.archiveUrl, props.language, scheme]);

  useEffect(() => {
    engine.current?.show(props.scene);
  }, [props.scene]);

  useEffect(() => {
    engine.current?.use(props.tool ?? 'look', props.scene.boundary ?? null);
    // A tool is taken up anew when it changes, with the boundary as it stands then.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.tool]);

  const { t } = useTranslator();
  return (
    <>
      <div
        ref={container}
        className="cs-map-live"
        role="region"
        aria-label={props.label}
        tabIndex={0}
        data-map-drawn={drawn ? 'true' : 'false'}
        onFocus={(event) => {
          setKeyboard(event.currentTarget.matches(':focus-visible'));
        }}
        onBlur={() => {
          setKeyboard(false);
        }}
      />
      {tip === null ? null : <DotTip tip={tip} />}
      {props.sayDot === undefined ? null : (
        <p className="tt-sr" aria-live="polite">
          {keyboard ? props.sayDot(tip?.by === 'keyboard' ? tip.name : null) : ''}
        </p>
      )}
      {/* The map's own controls (D-04): the keys of + and − do what the wheel and the keys of the region do. */}
      <span className="cs-map-group cs-map-zoom">
        <IconButton
          icon="plus"
          name={t('console.map.zoom-in')}
          onClick={() => {
            engine.current?.zoom(1);
          }}
        />
        <IconButton
          icon="minus"
          name={t('console.map.zoom-out')}
          onClick={() => {
            engine.current?.zoom(-1);
          }}
        />
      </span>
    </>
  );
}

/** Half the widest a name over a dot is drawn, so that it never leaves the map. */
const TIP_HALF = 120;
/** Under this distance from the top a name is drawn under its dot, not over it. */
const TIP_ROOM = 44;

/** The name of a dot over it, kept inside the map: under the dot near the top, pulled in near a side. */
function DotTip({ tip }: { readonly tip: MapTip }) {
  const left = Math.min(Math.max(tip.x, TIP_HALF), Math.max(TIP_HALF, tip.width - TIP_HALF));
  return (
    <p
      className={`cs-map-tip${tip.y < TIP_ROOM ? ' is-under' : ''}`}
      style={{ left, top: tip.y }}
      aria-hidden="true"
    >
      {tip.name}
    </p>
  );
}
