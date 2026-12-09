import { readFileSync } from 'node:fs';
import path from 'node:path';

import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Link } from 'react-router-dom';

import MetaPixelPageViews from '@/analytics/MetaPixelPageViews';
import { renderWithProviders } from '../../../utils/renderWithProviders';

/**
 * What Meta is told about a visit.
 *
 * Two halves that have to agree. The snippet in index.html installs the pixel and counts
 * the page the visitor arrived on; the component counts every move after that, because
 * this site never reloads the document. Count the arrival in both places and every visit
 * is reported twice; count it in neither and a campaign looks like it brought nobody.
 */
const indexHtml = readFileSync(path.resolve(__dirname, '../../../../index.html'), 'utf8');

const PIXEL_ID = '1734222881552943';

/**
 * Nothing measures anybody before they have been asked.
 *
 * The pixel used to be a snippet in index.html that ran before the bundle, which is the
 * best place for it if counting is all that matters, and an impossible place for it once
 * there is a banner: the visit was reported before anyone could be shown a question. It
 * lives in the bundle now and runs only on a yes.
 *
 * These read the document itself rather than the code, because the document is the thing
 * that would betray the promise - a snippet put back there would fire for everyone and no
 * test of the loader would notice.
 */
describe('the page the visitor is served', () => {
  it('asks Meta for nothing at all', () => {
    expect(indexHtml).not.toContain('fbq');
    expect(indexHtml).not.toContain('facebook');
  });

  /** Not even the no-script image, which no script could have gated. */
  it('carries no tracking image either', () => {
    expect(indexHtml).not.toContain('facebook.com/tr');
    expect(indexHtml).not.toContain(PIXEL_ID);
  });

  it('loads nothing from Meta before the bundle', () => {
    expect(indexHtml).not.toContain('connect.facebook.net');
  });
});

describe('where the pixel lives now', () => {
  const loader = readFileSync(
    path.resolve(__dirname, '../../../../src/analytics/metaPixel.ts'),
    'utf8',
  );

  it('is initialised with the pixel the campaigns report to', () => {
    expect(loader).toContain(PIXEL_ID);
    expect(loader).toContain("'init'");
  });

  it('counts the page it was switched on from', () => {
    expect(loader).toContain("'track', 'PageView'");
  });

  /**
   * The exclusion that survived the move: a local machine is development, not an
   * audience, and agreeing there must not put our own work into the ad reports.
   */
  it('still leaves itself out on localhost', () => {
    expect(loader).toContain('localhost');
    expect(loader).toMatch(/\^\(localhost/);
  });
});

const drawTracker = () =>
  renderWithProviders(
    <>
      <MetaPixelPageViews />
      <Link to="/courses">до каталогу</Link>
      <Link to="/cookies">до cookie</Link>
    </>,
    { initialEntries: ['/'] },
  );

describe('page views on the way round the site', () => {
  let fbq: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fbq = vi.fn();
    window.fbq = fbq as unknown as MetaPixelFbq;
  });

  /** index.html already sent this one. */
  it('does not count the page the visitor arrived on a second time', async () => {
    drawTracker();

    await screen.findByRole('link', { name: 'до каталогу' });

    expect(fbq).not.toHaveBeenCalled();
  });

  it('counts a move to another page', async () => {
    const user = userEvent.setup();
    drawTracker();

    await user.click(await screen.findByRole('link', { name: 'до каталогу' }));

    await waitFor(() => {
      expect(fbq).toHaveBeenCalledWith('track', 'PageView');
    });
    expect(fbq).toHaveBeenCalledTimes(1);
  });

  it('counts each page separately as the visitor goes on', async () => {
    const user = userEvent.setup();
    drawTracker();

    await user.click(await screen.findByRole('link', { name: 'до каталогу' }));
    await user.click(await screen.findByRole('link', { name: 'до cookie' }));

    await waitFor(() => {
      expect(fbq).toHaveBeenCalledTimes(2);
    });
  });

  /** Clicking the link to the page already open is not a new page view. */
  it('does not count standing still', async () => {
    const user = userEvent.setup();
    drawTracker();

    await user.click(await screen.findByRole('link', { name: 'до каталогу' }));
    await waitFor(() => {
      expect(fbq).toHaveBeenCalledTimes(1);
    });

    await user.click(screen.getByRole('link', { name: 'до каталогу' }));

    expect(fbq).toHaveBeenCalledTimes(1);
  });

  /** On localhost the snippet never ran, so there is nothing to call. */
  it('says nothing, and breaks nothing, where the pixel was not installed', async () => {
    delete window.fbq;
    const user = userEvent.setup();
    drawTracker();

    await user.click(await screen.findByRole('link', { name: 'до каталогу' }));

    expect(await screen.findByRole('link', { name: 'до cookie' })).toBeInTheDocument();
  });
});
