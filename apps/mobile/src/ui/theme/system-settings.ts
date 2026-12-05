import { useEffect, useState } from 'react';
import { AccessibilityInfo, useColorScheme } from 'react-native';

/** What a phone says about one of its accessibility settings; `false` until it has answered. */
function useSetting(
  read: () => Promise<boolean>,
  event: 'reduceTransparencyChanged' | 'reduceMotionChanged',
): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let listening = true;
    void read().then((value) => {
      if (listening) setOn(value);
    });
    const subscription = AccessibilityInfo.addEventListener(event, setOn);
    return () => {
      listening = false;
      subscription.remove();
    };
  }, [read, event]);
  return on;
}

const readReduceTransparency = () => AccessibilityInfo.isReduceTransparencyEnabled();
const readReduceMotion = () => AccessibilityInfo.isReduceMotionEnabled();

/** The person asked the system for less transparency: glass becomes solid. */
export const useReduceTransparency = () =>
  useSetting(readReduceTransparency, 'reduceTransparencyChanged');

/** The person asked the system for less motion: nothing glides and nothing loops. */
export const useReduceMotion = () => useSetting(readReduceMotion, 'reduceMotionChanged');

/** The system is dark: a phone knows it from the first render. */
export const useDarkScheme = () => useColorScheme() === 'dark';
