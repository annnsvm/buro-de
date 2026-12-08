export {};

declare global {
  /**
   * The pixel's queue function, installed by the snippet in index.html.
   *
   * Optional on purpose. The snippet leaves itself out on localhost, so in development
   * and under the tests there is no `fbq` at all, and every call has to cope with that
   * rather than assume Meta's script arrived.
   */
  type MetaPixelFbq = (
    command: 'init' | 'track' | 'trackCustom',
    nameOrId: string,
    params?: Record<string, unknown>,
  ) => void;

  interface Window {
    fbq?: MetaPixelFbq;
  }
}
