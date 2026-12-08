/**
 * The part of `wawoff2` the API uses (it ships no types): turning a WOFF2
 * font back into the TrueType it was made from, which `@resvg/resvg-js`
 * loads and a WOFF2 it silently does not.
 */
declare module 'wawoff2' {
  export function decompress(woff2: Uint8Array): Promise<Uint8Array>;
}
