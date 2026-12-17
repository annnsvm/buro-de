import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import PlatformPreview from '@/features/landing/PlatformPreview';
import HomePage from '@/pages/HomePage/HomePage';
import { i18nReady } from '@/i18n';
import { renderWithProviders } from '../../../utils/renderWithProviders';

const TITLE = 'Від «мовчу» до «як вдома»';
const SUBTITLE = 'Діма приїхав до Німеччини й не зміг замовити каву. Подивись, що змінилося.';

/** Vitest runs with the frontend package as its root, and `public/` is copied verbatim. */
const publicPath = (served: string) => resolve(process.cwd(), `public${served}`);

beforeAll(async () => {
  class MockIntersectionObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Object.defineProperty(window, 'IntersectionObserver', {
    writable: true,
    configurable: true,
    value: MockIntersectionObserver,
  });
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: (query: string) => ({
      matches: query.includes('prefers-reduced-motion'),
      media: query,
      addEventListener() {},
      removeEventListener() {},
    }),
  });
  /**
   * jsdom has no media pipeline, so `play()` is a stub that throws. Without this the
   * click handler blows up before it can reveal the controls.
   */
  Object.defineProperty(window.HTMLMediaElement.prototype, 'play', {
    writable: true,
    configurable: true,
    value: vi.fn().mockResolvedValue(undefined),
  });
  await i18nReady;
});

describe('the student story block', () => {
  it('tells Діма’s story rather than walking through the platform', async () => {
    renderWithProviders(<PlatformPreview />);

    expect(screen.getByRole('heading', { name: TITLE })).toBeInTheDocument();
    expect(screen.getByText(SUBTITLE)).toBeInTheDocument();
    expect(screen.getByText('ІСТОРІЯ СТУДЕНТА')).toBeInTheDocument();

    /**
     * The block kept its old `platform*` translation keys, so a half-finished copy
     * change would leave the walkthrough wording on screen next to Діма's face.
     */
    expect(screen.queryByText('Подивись, як працює Büro.de')).not.toBeInTheDocument();
    expect(screen.queryByText('Огляд платформи')).not.toBeInTheDocument();
  });

  it('points the player at the film, its poster and the Ukrainian captions', () => {
    const { container } = renderWithProviders(<PlatformPreview />);

    const video = container.querySelector('video');
    expect(video).not.toBeNull();
    expect(video).toHaveAttribute('poster', '/assets/film/dima-story-v1.webp');
    /**
     * Without this the browser starts pulling the film on every visit to the landing
     * page, for a video most people never press play on - and now that it lives on
     * another host, `none` also saves the connection to Cloudinary.
     */
    expect(video).toHaveAttribute('preload', 'none');

    const sources = [...container.querySelectorAll('video source')].map((el) => ({
      src: el.getAttribute('src'),
      type: el.getAttribute('type'),
    }));

    /**
     * Order is the whole mechanism: the browser takes the first `type` it can play, so
     * AV1 has to come first or every visitor gets the 27 MB H.264 cut instead of 14 MB.
     */
    expect(sources).toEqual([
      {
        src: 'https://res.cloudinary.com/cp84c1oz/video/upload/vc_av1,q_auto/landing/dima-story-v1.mp4',
        type: 'video/mp4; codecs="av01.0.08M.08"',
      },
      {
        src: 'https://res.cloudinary.com/cp84c1oz/video/upload/q_auto/landing/dima-story-v1.mp4',
        type: 'video/mp4',
      },
    ]);

    /**
     * Chrome answers `canPlayType('video/mp4; codecs="av01"')` with an empty string, so
     * an abbreviated codec string makes it skip AV1 without any visible error. Checked
     * in a real Chrome; the full string answers "probably".
     */
    expect(sources[0].type).toMatch(/codecs="av01\.\d+\.\d+[MH]\.\d+"/);

    const track = container.querySelector('video track');
    expect(track).toHaveAttribute('src', '/assets/film/dima-story-uk-v1.vtt');
    expect(track).toHaveAttribute('srclang', 'uk');
    expect(track).toHaveAttribute('kind', 'captions');
  });

  it('keeps the whole frame on screen in fullscreen instead of cropping it', () => {
    const { container } = renderWithProviders(<PlatformPreview />);

    /**
     * Inside the block the box is 16:9 and so is the film, which makes `cover` and
     * `contain` look the same. Fullscreen is where they part: it hands the element the
     * whole screen, and on a display that is not 16:9 `cover` fills it by cutting the
     * sides off the frame.
     */
    expect(container.querySelector('video')).toHaveClass('object-contain');
    expect(container.querySelector('video')).not.toHaveClass('object-cover');
  });

  it('ships the poster and the captions it points at, and no film', () => {
    const poster = publicPath('/assets/film/dima-story-v1.webp');
    const captions = publicPath('/assets/film/dima-story-uk-v1.vtt');

    /**
     * A typo in either path is invisible at build time and silently leaves the block
     * without its artwork or its subtitles, so check both are where the component looks.
     */
    expect(statSync(poster).size).toBeGreaterThan(10_000);
    expect(readFileSync(captions, 'utf8').startsWith('WEBVTT')).toBe(true);

    /**
     * The poster is the one image a visitor sees before pressing play, so it is worth
     * keeping it small enough to arrive with the rest of the page.
     */
    expect(statSync(poster).size).toBeLessThan(400_000);

    /**
     * The film itself must not come back into `public/`. It would be served by Render,
     * whose Hobby plan includes 5 GB of outbound traffic a month, and it would sit in
     * git history forever at twenty-odd megabytes - the two things moving it to
     * Cloudinary was meant to avoid.
     */
    expect(existsSync(publicPath('/assets/film/dima-story-v1.mp4'))).toBe(false);
  });

  it('starts the film and hands over the controls when the play button is pressed', async () => {
    const user = userEvent.setup();
    const { container } = renderWithProviders(<PlatformPreview />);

    const video = container.querySelector('video') as HTMLVideoElement;
    expect(video).not.toHaveAttribute('controls');

    await user.click(screen.getByRole('button', { name: 'Відтворити історію Діми' }));

    expect(video.play).toHaveBeenCalled();
    expect(video).toHaveAttribute('controls');
  });

  it('takes a click anywhere on the poster, not only on the circle', () => {
    renderWithProviders(<PlatformPreview />);

    /**
     * Someone who aims at Діма's face means "play" as much as someone who aims at the
     * circle, and a miss costs a view. The button is therefore the whole frame, with
     * the circle drawn inside it.
     */
    const play = screen.getByRole('button', { name: 'Відтворити історію Діми' });
    expect(play).toHaveClass('absolute', 'inset-0');

    /** The duration chip paints on top of that button, so it must let clicks through. */
    expect(screen.getByText('Дивитись історію - 2 хв')).toHaveClass('pointer-events-none');
  });

  it('keeps the poster and the play button when the block is rendered with no film', () => {
    const { container } = renderWithProviders(<PlatformPreview sources={null} />);

    expect(container.querySelector('video')).toBeNull();
    expect(screen.getByRole('button', { name: /Відео-огляд з’явиться тут/ })).toBeDisabled();
  });

  it('stands right after the pain it answers, before the benefits', () => {
    renderWithProviders(<HomePage />);

    const pain = screen.getByRole('heading', {
      name: 'Слова вчиш. А говорити все одно страшно.',
    });
    const story = screen.getByRole('heading', { name: TITLE });
    const benefits = screen.getByRole('heading', {
      name: 'Німецька для життя в Німеччині, а не для підручника',
    });

    const isBefore = (a: Element, b: Element) =>
      Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

    expect(isBefore(pain, story)).toBe(true);
    expect(isBefore(story, benefits)).toBe(true);
  });
});
