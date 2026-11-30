/**
 * `react-native` as a library built for React Native finds it in the browser
 * of the tests: `react-native-web`, and the two names such a library imports
 * for its native half and never uses on the web. Metro lets a missing name
 * through as `undefined`; the bundler of the tests refuses one, so they are
 * given here.
 */
export * from 'react-native-web';

export const TurboModuleRegistry = { get: () => null, getEnforcing: () => null };
export const codegenNativeComponent = () => null;
