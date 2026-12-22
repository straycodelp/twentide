/** The version of this build, set by the bundler. */
// oxlint-disable-next-line no-underscore-dangle -- the usual shape of a name the bundler replaces
declare const __APP_VERSION__: string;

/** The address of an image, given by the bundler. */
declare module '*.svg' {
  const address: string;
  export default address;
}
