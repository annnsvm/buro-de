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

describe('the pixel in the page head', () => {
  it('is initialised with the pixel the campaigns report to', () => {
    expect(indexHtml).toContain(`fbq('init', '${PIXEL_ID}')`);
  });

  it('counts the page the visitor landed on', () => {
    expect(indexHtml).toContain("fbq('track', 'PageView')");
  });

  /**
   * The guard, written out rather than assumed: without it every `npm run dev` session
   * and every page opened while building the site lands in the ad reports.
   */
  it('leaves itself out on localhost', () => {
    expect(indexHtml).toContain('localhost');
    expect(indexHtml).toMatch(/if\s*\(!\/\^\(localhost/);
  });

  /** A visitor with scripts off is still a visitor. */
  it('falls back to the plain image when scripts are off', () => {
    expect(indexHtml).toContain(`facebook.com/tr?id=${PIXEL_ID}&ev=PageView&noscript=1`);
  });

  /**
   * That fallback is an img, and inside head a noscript element may hold only link, style
   * and meta. Put there, it is invalid html and parse5 abandons the document - and parse5
   * is what the prerender step reads index.html with, so the cost is not a warning but
   * every prerendered page. It was in head when first written; this is why it moved.
   */
  it('keeps the no-script image out of the head, where it would be invalid', () => {
    const head = indexHtml.slice(0, indexHtml.indexOf('</head>'));

    expect(head).toContain(`fbq('init', '${PIXEL_ID}')`);
    expect(head).not.toContain('facebook.com/tr?id=');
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
