/**
 * What this app tells Meta, and the one thing it is for.
 *
 * The pixel itself is installed by a snippet in index.html, where Meta's own instructions
 * put it: it loads before the bundle, so a visitor who leaves while React is still being
 * parsed is counted all the same. That snippet also sends the first page view.
 *
 * Every view after the first is this file's job, because the site is a single page. Going
 * from the landing page to the catalogue to a course never reloads the document, so on its
 * own the snippet would report one view per visit - always the page the visitor arrived on -
 * and a campaign pointed at the catalogue would look as if nobody ever got there.
 */

/** Sends a page view, and does nothing where the pixel was not installed. */
export const trackPageView = (): void => {
  window.fbq?.('track', 'PageView');
};
