/**
 * A picture imported by a component. Metro gives the number of the asset, the
 * bundler of the tests gives its address; an `Image` takes either.
 */
declare module '*.jpg' {
  const source: import('react-native').ImageSourcePropType;
  export default source;
}
