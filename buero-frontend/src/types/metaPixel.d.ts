export {};

declare global {
  /**
   * The pixel's queue function, installed by the snippet in index.html.
   *
   * Optional on purpose. The snippet leaves itself out on localhost, so in development
   * and under the tests there is no `fbq` at all, and every call has to cope with that
   * rather than assume Meta's script arrived.
   *
   * The fourth argument is Meta's own options object. The only thing this app puts in it
   * is `eventID`: given the same id twice, Meta keeps one event. It is a second line of
   * defence behind the server's own once-per-order rule, and it is what would let a
   * server-sent Purchase and this one be recognised as the same sale if the Conversions
   * API is ever added.
   */
  type MetaPixelFbq = (
    command: 'init' | 'track' | 'trackCustom',
    nameOrId: string,
    params?: Record<string, unknown>,
    options?: { eventID?: string },
  ) => void;

  interface Window {
    fbq?: MetaPixelFbq;
  }
}
