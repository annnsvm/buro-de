import { screen, waitFor } from '@testing-library/react';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import CourseEditorShell from '@/features/course-managment/course-editor/components/CourseEditorShell';
import CoursesCatalogPage from '@/pages/CoursesCatalogPage/CoursesCatalogPage';
import { ROUTES } from '@/helpers/routes';
import { i18nReady } from '@/i18n';
import { renderWithProviders } from '../../../utils/renderWithProviders';

/**
 * The students page has to be reachable by clicking.
 *
 * There is no menu for the teacher anywhere on the site - the course editor is opened by
 * its address too - so a page with no link into it is a page that exists only for whoever
 * remembers the URL. The editor header already carries "Усі курси", and this sits beside
 * it because the editor is where the teacher actually spends time.
 */
beforeAll(async () => {
  await i18nReady;
});

const drawEditorShell = () =>
  renderWithProviders(
    <CourseEditorShell
      aside={<aside />}
      onRequestOpenCourseStructureMobile={() => undefined}
    >
      <div />
    </CourseEditorShell>,
  );

describe('getting to the students page', () => {
  it('is linked from the course editor', async () => {
    drawEditorShell();

    const links = await screen.findAllByRole('link', { name: 'Студенти' });

    expect(links.length).toBeGreaterThan(0);
    for (const link of links) {
      expect(link).toHaveAttribute('href', ROUTES.TEACHER_STUDENTS);
    }
  });

  /** On a phone the header collapses into a menu, and the link has to be in there too. */
  it('is in the phone menu as well as the desktop header', async () => {
    drawEditorShell();

    const links = await screen.findAllByRole('link', { name: 'Студенти' });

    expect(links.length).toBe(2);
  });

  it('does not displace the link that was already there', async () => {
    drawEditorShell();

    const courses = await screen.findAllByRole('link', { name: 'Усі курси' });

    expect(courses.length).toBeGreaterThan(0);
  });
});

/**
 * And from the catalogue, which is where the teacher actually starts.
 *
 * The first attempt put the link in the course editor's header alone - two clicks further
 * in, inside one course - and the author simply did not have it: she works from
 * `/courses`, the page with the course cards and "create a course" on it.
 */
describe('getting there from the catalogue', () => {
  /**
   * jsdom has no `matchMedia`, and the catalogue hero asks for it on mount. Restored by
   * deleting rather than by assigning undefined: the property never existed, and leaving
   * an `undefined` one behind would make a later `typeof window.matchMedia` lie.
   */
  beforeAll(() => {
    if (typeof window.matchMedia !== 'function') {
      Object.defineProperty(window, 'matchMedia', {
        configurable: true,
        writable: true,
        value: (query: string) => ({
          matches: false,
          media: query,
          onchange: null,
          addEventListener: () => undefined,
          removeEventListener: () => undefined,
          addListener: () => undefined,
          removeListener: () => undefined,
          dispatchEvent: () => false,
        }),
      });
    }
  });

  /** Same gap, same reason: the hero watches itself into view. */
  beforeAll(() => {
    if (typeof (globalThis as { IntersectionObserver?: unknown }).IntersectionObserver !== 'function') {
      Object.defineProperty(globalThis, 'IntersectionObserver', {
        configurable: true,
        writable: true,
        value: class {
          observe() {}
          unobserve() {}
          disconnect() {}
          takeRecords() {
            return [];
          }
        },
      });
    }
  });

  afterAll(() => {
    delete (window as { matchMedia?: unknown }).matchMedia;
    delete (globalThis as { IntersectionObserver?: unknown }).IntersectionObserver;
  });

  const drawCatalogue = (role: 'teacher' | 'student') =>
    renderWithProviders(<CoursesCatalogPage />, {
      preloadedState: {
        user: {
          currentUser: {
            id: 'u1',
            email: 'teacher@example.com',
            name: 'Anna',
            role,
            language: 'uk',
          },
          status: 'idle',
          error: null,
        },
      } as never,
    });

  it('is on the catalogue for a teacher', async () => {
    drawCatalogue('teacher');

    const link = await screen.findByRole('link', { name: 'Студенти' });

    expect(link).toHaveAttribute('href', '/teacher/students');
  });

  /** A student must not be shown a door into other people's accounts. */
  it('is not there for a student', async () => {
    drawCatalogue('student');

    await waitFor(() =>
      expect(screen.queryByRole('link', { name: 'Студенти' })).not.toBeInTheDocument(),
    );
  });
});
