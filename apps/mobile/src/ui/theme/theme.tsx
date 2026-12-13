import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { Platform, type TextStyle } from 'react-native';

import {
  blur,
  color,
  font,
  iconStroke,
  lift,
  motion,
  radius,
  size,
  space,
  type,
  type ColorRole,
  type LiftRole,
  type RadiusRole,
  type Scheme,
  type SizeRole,
  type System,
  type TypeRole,
} from '../tokens.generated';
import { fontOf } from './fonts';
import { useDarkScheme, useReduceMotion, useReduceTransparency } from './system-settings';

/** How far a role of the type scale follows the text size of the system. */
const LARGEST = { full: 2, capped: 1.3, none: 1 } as const;

export interface Theme {
  readonly scheme: Scheme;
  /** Whose habits the components follow: shapes, target sizes, the kind of pane. */
  readonly system: System;
  /**
   * A pane of glass is drawn solid: on Android, in the sun theme, in the saver
   * mode and with "reduce transparency" (design/system/css/materials.css).
   */
  readonly solid: boolean;
  /** Nothing glides and nothing loops: "reduce motion", and the saver mode. */
  readonly still: boolean;
  /**
   * The text size the components page asks for. In the product it is 1: the
   * system scales text itself, within the limit of each role.
   */
  readonly textScale: number;
  readonly color: Readonly<Record<ColorRole, string>>;
  readonly lift: Readonly<Record<LiftRole, string>>;
  readonly blur: Readonly<Record<'regular' | 'clear' | 'tint', number>>;
  readonly iconStroke: number;
  readonly radius: Readonly<Record<RadiusRole, number>>;
  readonly size: Readonly<Record<SizeRole, number>>;
  readonly space: typeof space;
  readonly motion: typeof motion;
  /** The style of a role of the type scale: face, size, line and tracking. */
  readonly text: (role: TypeRole) => TextStyle;
  /** The most the system's text size may enlarge a role (`maxFontSizeMultiplier`). */
  readonly largest: (role: TypeRole) => number;
  /** A size that grows with the text beside it, as far as `role` grows. */
  readonly scaled: (value: number, role: TypeRole) => number;
}

export interface ThemeOptions {
  /** Light or dark follows the system; the sun theme is the person's own switch. */
  readonly scheme?: Scheme | undefined;
  readonly system?: System | undefined;
  /** The saver mode: solid panes and no motion, whatever the system says. */
  readonly saver?: boolean | undefined;
  readonly textScale?: number | undefined;
}

function build(
  scheme: Scheme,
  system: System,
  solid: boolean,
  still: boolean,
  textScale: number,
): Theme {
  const scaleOf = (role: TypeRole) => Math.min(textScale, LARGEST[type[role].scales]);
  return {
    scheme,
    system,
    solid,
    still,
    textScale,
    color: color[scheme],
    lift: lift[scheme],
    blur: blur[scheme],
    iconStroke: iconStroke[scheme],
    radius: radius[system],
    size: size[system],
    space,
    motion,
    text(role) {
      const t = type[role];
      const scale = scaleOf(role);
      return {
        ...fontOf(t.font, t.weight, t.italic, font[t.font].fallback),
        fontSize: t.size * scale,
        lineHeight: t.line * scale,
        letterSpacing: trackingOf(t) * t.size * scale,
        // A timetable is read in columns: numerals keep one width everywhere.
        fontVariant: ['tabular-nums', 'lining-nums'],
      };
    },
    largest: (role) => LARGEST[type[role].scales],
    scaled: (value, role) => value * scaleOf(role),
  };
}

/**
 * The tracking a role is set with here, in ems. Android's own text engine
 * lays out a line with negative tracking a fraction of a pixel wider than
 * React Native measures it, and a line that just fits breaks at its last space
 * ("Добавить в / маршрут"). There the words of the interface — the text face:
 * titles, rows, the label of an action — are set untracked, as Material's own
 * titles and labels are; the numerals and the guide keep theirs. Read when the
 * text is styled, so that it is the engine drawing it that decides, not the
 * system a theme is drawn for.
 */
function trackingOf(role: { readonly font: string; readonly tracking: number }): number {
  return Platform.OS === 'android' && role.font === 'text' && role.tracking < 0 ? 0 : role.tracking;
}

const systemOfDevice: System =
  Platform.OS === 'ios' ? 'ios' : Platform.OS === 'android' ? 'android' : 'web';

const ThemeContext = createContext<Theme>(build('light', systemOfDevice, false, false, 1));

/**
 * Gives everything below it the tokens of one theme on one system. Without
 * options it follows the device: light or dark, its own system, its settings
 * for transparency and motion. A provider inside another starts again from
 * the device, which is how the components page shows two themes side by side.
 */
export function ThemeProvider({
  scheme,
  system = systemOfDevice,
  saver = false,
  textScale = 1,
  children,
}: ThemeOptions & { readonly children: ReactNode }) {
  const deviceScheme = useDarkScheme() ? 'dark' : 'light';
  const reduceTransparency = useReduceTransparency();
  const reduceMotion = useReduceMotion();

  const chosen = scheme ?? deviceScheme;
  const solid = system === 'android' || chosen === 'sun' || saver || reduceTransparency;
  const still = saver || reduceMotion;

  const theme = useMemo(
    () => build(chosen, system, solid, still, textScale),
    [chosen, system, solid, still, textScale],
  );
  return <ThemeContext value={theme}>{children}</ThemeContext>;
}

/** The tokens a component draws with. A component takes every colour, size and distance from here. */
export function useTheme(): Theme {
  return useContext(ThemeContext);
}
