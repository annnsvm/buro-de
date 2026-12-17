import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { renderWithProviders } from '../../../utils/renderWithProviders';
import type { ImportPreview, ImportTarget } from '@/api/questionImportApi';

/**
 * The button has to agree with the preview above it.
 *
 * A lesson can be made of things that are not questions - a text to read, a recording, a spoken
 * task that gets checked - and the server writes such a lesson now. The preview says so in words:
 * "без питань", the lesson's materials listed under it. The button, though, was tied to the
 * question count alone, so the author read an accurate account of what would be written above a
 * button that refused to write it, with nothing on screen explaining why.
 *
 * Caught by importing a real file into a real course, not by a test, which is why one exists now.
 */

const importQuestions = vi.fn();

vi.mock('@/api/questionImportApi', () => ({
  importQuestions: (...args: unknown[]) => importQuestions(...args),
}));

const target = (over: Partial<ImportTarget> = {}): ImportTarget => ({
  title: '2.7 - Місія: день народження друга',
  existingMaterialId: 'material-1',
  questionCount: 0,
  points: 0,
  typeCounts: {},
  alternatives: [],
  elementCounts: { voice: 2 },
  voiceTasks: [
    {
      id: 'v-geburtstag-1',
      title: 'Друг запрошує вас на день народження.',
      persona: 'Max, ваш друг',
      criteriaCount: 3,
      warnings: [],
    },
  ],
  ...over,
});

const preview = (over: Partial<ImportPreview> = {}): ImportPreview => ({
  mode: 'practice',
  targets: [target()],
  totalQuestions: 0,
  problems: [],
  unusable: [],
  ...over,
});

/** jsdom ships a `File` whose `text()` is missing, and the modal reads the file with it. */
const chosen = (body: string): File => {
  const file = new File([body], 'voice.csv', { type: 'text/csv' });
  Object.defineProperty(file, 'text', { value: () => Promise.resolve(body) });
  return file;
};

const open = async () => {
  const { default: ImportQuestionsModal } = await import(
    '@/features/course-managment/components/ImportQuestionsModal/ImportQuestionsModal'
  );

  renderWithProviders(
    <ImportQuestionsModal
      isOpen
      handleOpenChange={() => {}}
      courseId="course-1"
      moduleId="module-1"
      moduleTitle="Module 0"
      onImported={() => {}}
    />,
  );
};

/** Picks the file and asks for the dry run, which is the only way to a preview. */
const checkTheFile = async () => {
  const input = document.querySelector('input[type="file"]') as HTMLInputElement;
  Object.defineProperty(input, 'files', { value: [chosen('ID,Урок,Тип\n')] });
  fireEvent.change(input);

  await waitFor(() => expect(screen.getByText('Перевірити файл')).toBeEnabled());
  fireEvent.click(screen.getByText('Перевірити файл'));
};

const importButton = (): HTMLButtonElement =>
  screen.getByText('Імпортувати').closest('button') as HTMLButtonElement;

beforeEach(() => {
  importQuestions.mockReset();
});

describe('a file holding a lesson with no questions', () => {
  it('can be imported, not only previewed', async () => {
    importQuestions.mockResolvedValue(preview());

    await open();
    await checkTheFile();

    await waitFor(() => expect(screen.getByText(/без питань/)).toBeInTheDocument());
    expect(importButton()).toBeEnabled();
  });

  it('still says plainly that it brings no questions', async () => {
    importQuestions.mockResolvedValue(preview());

    await open();
    await checkTheFile();

    /** The honest line, rather than "0 питань, 0 балів", which read as a file that failed. */
    await waitFor(() => expect(screen.getByText(/без питань/)).toBeInTheDocument());
  });
});

describe('a file holding a lesson with questions', () => {
  it('can be imported, as it always could', async () => {
    importQuestions.mockResolvedValue(
      preview({
        targets: [target({ questionCount: 12, points: 12, elementCounts: {}, voiceTasks: [] })],
        totalQuestions: 12,
      }),
    );

    await open();
    await checkTheFile();

    await waitFor(() => expect(screen.getByText(/12 питань/)).toBeInTheDocument());
    expect(importButton()).toBeEnabled();
  });
});

describe('a file with nothing a student would touch', () => {
  it('leaves the button off, because there is nothing to write', async () => {
    importQuestions.mockResolvedValue(preview({ targets: [], totalQuestions: 0 }));

    await open();
    await checkTheFile();

    await waitFor(() => expect(importButton()).toBeDisabled());
  });
});
