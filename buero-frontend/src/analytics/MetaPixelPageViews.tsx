import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';

import { trackPageView } from './metaPixel';

/**
 * Reports a page view to Meta on every move between pages.
 *
 * Renders nothing and sits at the root of the route tree, so it is mounted once and stays
 * mounted for the whole visit however deep into a course the student goes.
 *
 * The path last reported is kept rather than a "first render" flag. Two things would
 * otherwise be counted that did not happen: React's development double-mount, which runs
 * the effect, undoes it and runs it again, and a change to the query string or the hash,
 * which is a new location to the router but the same page to a reader.
 */
const MetaPixelPageViews = () => {
  const { pathname } = useLocation();
  const reportedPath = useRef<string | null>(null);

  useEffect(() => {
    /**
     * The page the visitor landed on is counted by the loader, not here.
     *
     * `loadMetaPixel` sends a `PageView` of its own as it starts, and it starts the
     * moment consent is given - whether that is on this visit's first page or on the
     * fifth. Counting the first location here as well would report that page twice.
     */
    if (reportedPath.current === null) {
      reportedPath.current = pathname;
      return;
    }

    if (reportedPath.current === pathname) return;

    reportedPath.current = pathname;
    trackPageView();
  }, [pathname]);

  return null;
};

export default MetaPixelPageViews;
