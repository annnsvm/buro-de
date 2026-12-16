import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client';
import {
  CourseMaterialType,
  PracticeElementKind,
  QuizMode,
} from '../../../generated/prisma/enums';
import { PrismaService } from '../../../prisma/prisma.service';
import { validateQuestion } from '../exercise-registry';
import {
  groupQuestions,
  parseQuestionCsv,
  type ParsedQuestion,
  type ParseProblem,
} from './parse-question-csv';

export type ImportTarget = {
  /** The quiz material this group of questions becomes. */
  title: string;
  /** Set when a material with this title already exists and will be replaced. */
  existingMaterialId: string | null;
  questionCount: number;
  typeCounts: Record<string, number>;
  points: number;
  /** Questions whose explanation mentions another acceptable wording. */
  alternatives: Array<{ id: string; prompt: string; wordings: string[] }>;
  /**
   * The practice elements this lesson brings, counted by kind.
   *
   * Without it a file of nothing but texts, recordings and spoken tasks previewed as "0
   * questions" and said nothing else - which reads as a file that failed to parse rather than
   * as a lesson made of other things.
   */
  elementCounts: Record<string, number>;
  /**
   * Every spoken task that will be checked, with what the author gave it.
   *
   * Listed rather than counted because this is the one kind whose answer costs money twice over,
   * and because everything that makes one wrong is invisible in a count: who answers, and
   * whether a criterion is one the checker is allowed to judge at all.
   *
   * The sample answer is not reported, though the budget's fallback depends on it: a row without
   * one is refused outright, so a field saying "yes, there is one" could never say anything else.
   */
  voiceTasks: Array<{
    id: string;
    title: string;
    persona: string | null;
    criteriaCount: number;
    /** Said rather than refused: the row imports, and the author decides what to do about it. */
    warnings: string[];
  }>;
};

export type ImportPreview = {
  mode: QuizMode;
  targets: ImportTarget[];
  totalQuestions: number;
  /** Rows that could not be read; they are reported and left out. */
  problems: ParseProblem[];
  /** Questions the exercise definitions consider unanswerable. */
  unusable: Array<{ id: string; reasons: string[] }>;
};

const TEST_MATERIAL_TITLE = 'Тест модуля';

/**
 * The words a spoken criterion must not be about.
 *
 * The checker reads a transcript; it never hears the recording. A criterion about pronunciation,
 * stress, accent or intonation is therefore one the student cannot earn and the checker is
 * expressly forbidden to judge - it would be marked against silently, every time.
 *
 * A warning and not a refusal, because the author may mean something the words only resemble,
 * and because a file that will not import teaches nobody which line to fix.
 */
const UNJUDGEABLE = /вимов|наголос|акцент|інтонац/i;

const voiceWarnings = (criteria: string[]): string[] =>
  criteria
    .filter((criterion) => UNJUDGEABLE.test(criterion))
    .map(
      (criterion) =>
        `критерій «${criterion}» про вимову або інтонацію, а перевірник читає розшифровку ` +
        'і не чує запису - цей бал неможливо заробити',
    );

/**
 * Loads a module's questions from the CSV the author writes them in.
 *
 * Adding sixty-four questions through a form, one at a time, is not a slow way of
 * filling the platform - it is the reason the platform stays empty. The file the
 * author already keeps is therefore the input, and importing it twice updates what is
 * there instead of creating a second copy, so a typo can be fixed in the file and
 * re-imported.
 */
@Injectable()
export class QuestionImportService {
  constructor(private readonly prisma: PrismaService) {}

  async preview(
    courseId: string,
    moduleId: string,
    csv: string,
    mode: QuizMode,
  ): Promise<ImportPreview> {
    const { plan, problems, unusable } = await this.buildPlan(
      courseId,
      moduleId,
      csv,
      mode,
    );

    return {
      mode,
      problems,
      unusable,
      totalQuestions: plan.reduce(
        (sum, target) => sum + target.questions.length,
        0,
      ),
      targets: plan.map((target) => ({
        title: target.title,
        existingMaterialId: target.existingMaterialId,
        questionCount: target.questions.length,
        points: target.questions.reduce(
          (sum, question) => sum + question.points,
          0,
        ),
        typeCounts: target.questions.reduce<Record<string, number>>(
          (counts, question) => {
            counts[question.type] = (counts[question.type] ?? 0) + 1;
            return counts;
          },
          {},
        ),
        alternatives: target.questions
          .filter((question) => question.suggestedAlternatives.length > 0)
          .map((question) => ({
            id: question.id,
            prompt: question.prompt,
            wordings: question.suggestedAlternatives,
          })),
        elementCounts: (target.elements ?? []).reduce<Record<string, number>>(
          (counts, element) => {
            counts[element.kind] = (counts[element.kind] ?? 0) + 1;
            return counts;
          },
          {},
        ),
        voiceTasks: (target.elements ?? [])
          .filter((element) => element.kind === PracticeElementKind.voice)
          .map((element) => ({
            id: element.id,
            title: element.title,
            persona: element.voicePersona,
            criteriaCount: element.criteria.length,
            warnings: voiceWarnings(element.criteria),
          })),
      })),
    };
  }

  /**
   * Writes the plan out. One transaction, so a file that fails halfway leaves the
   * module as it was rather than half-imported.
   */
  async commit(
    courseId: string,
    moduleId: string,
    csv: string,
    mode: QuizMode,
    options: { passingScore?: number; acceptAlternatives?: boolean } = {},
  ): Promise<ImportPreview & { created: number; updated: number }> {
    const { plan, problems, unusable } = await this.buildPlan(
      courseId,
      moduleId,
      csv,
      mode,
    );

    let created = 0;
    let updated = 0;
    const lastIndex = await this.prisma.courseMaterial.aggregate({
      where: { moduleId },
      _max: { orderIndex: true },
    });
    let nextIndex = (lastIndex._max.orderIndex ?? -1) + 1;

    await this.prisma.$transaction(async (tx) => {
      for (const target of plan) {
        let materialId = target.existingMaterialId;

        if (materialId) {
          await tx.courseMaterial.update({
            where: { id: materialId },
            data: {
              quizMode: mode,
              ...(options.passingScore !== undefined && {
                passingScore: options.passingScore,
              }),
            },
          });
          updated += 1;
        } else {
          const material = await tx.courseMaterial.create({
            data: {
              moduleId,
              /**
               * Lesson exercises become a practice; the module test stays a quiz. The practice
               * is what a lesson's questions belong to now, and importing straight into one
               * saves the teacher creating it by hand and then filling it.
               */
              type:
                mode === QuizMode.test
                  ? CourseMaterialType.quiz
                  : CourseMaterialType.practice,
              title: target.title,
              // The questions live in their own table; the JSON stays empty.
              content: {},
              /**
               * A draft, deliberately. The questions and texts an import brings in were
               * already drafts, but the material around them appeared in the lesson list
               * at once - so a student saw an empty practice and a course that looked
               * broken. Nothing from an import reaches a student until the teacher
               * publishes the module.
               */
              publishedAt: null,
              quizMode: mode,
              ...(options.passingScore !== undefined && {
                passingScore: options.passingScore,
              }),
              orderIndex: nextIndex,
            },
          });
          nextIndex += 1;
          materialId = material.id;
          created += 1;
        }

        /**
         * The file is the source of truth for a lesson's questions - but only for a lesson whose
         * rows include questions at all.
         *
         * Without that condition, the change that lets a lesson of nothing but texts and spoken
         * tasks be imported would also let such a file empty an existing practice: matched by
         * title, with no question rows to keep, `notIn: []` deletes every question the practice
         * has. A file holding only the Sprechen rows of a lesson - which is a perfectly ordinary
         * way to keep files - would quietly wipe that lesson's grammar questions.
         *
         * Nothing is lost by the guard: until now such a lesson was dropped from the plan
         * entirely, so no file could empty a lesson this way in the first place.
         */
        if (target.questions.length > 0) {
          const keptIds = target.questions.map((question) => question.id);
          await tx.question.deleteMany({
            where: { materialId, id: { notIn: keptIds } },
          });
        }

        /**
         * The texts and audio first, because a question carries the id of the one it is about.
         * They are upserted by the author's own id, so re-importing corrects a text in place
         * rather than orphaning every question that referred to it.
         */
        for (const [index, element] of (target.elements ?? []).entries()) {
          const elementData = {
            materialId,
            block: element.block,
            kind: element.kind as PracticeElementKind,
            title: element.title,
            body: element.body,
            transcript: element.transcript,
            sampleAnswer: element.sampleAnswer,
            hints: element.hints,
            /** A letter's rubric and the length it is counted against. */
            criteria: element.criteria,
            minSentences: element.minSentences,
            maxSentences: element.maxSentences,
            /** The author's rules for marking this one task. For the checker, never the student. */
            checkerNote: element.checkerNote,
            /** Who answers a spoken task back. Null for every other kind. */
            voicePersona: element.voicePersona,
            /**
             * The file the row asked for, by name. Re-importing must not wipe a recording that
             * has already been uploaded, so `audioUrl` is deliberately not in this update.
             */
            audioFileName: element.audioFileName,
            orderIndex: index,
          };
          await tx.practiceElement.upsert({
            where: { id: element.id },
            create: { id: element.id, ...elementData },
            update: elementData,
          });
        }

        for (const [index, question] of target.questions.entries()) {
          const acceptedAnswers = options.acceptAlternatives
            ? [...question.acceptedAnswers, ...question.suggestedAlternatives]
            : question.acceptedAnswers;

          const data = {
            materialId,
            type: question.type,
            prompt: question.prompt,
            payload: {
              ...(question.options.length > 0 && { options: question.options }),
              ...((question as { tokens?: string[] }).tokens && {
                tokens: (question as { tokens?: string[] }).tokens,
              }),
            } as Prisma.InputJsonObject,
            acceptedAnswers,
            explanation: question.explanation,
            points: question.points,
            /**
             * The "Урок" column: for a lesson quiz it is the lesson, which already
             * names the material, and for a test it is the part - "ЧАСТИНА 2 · dass і
             * das". Keeping it on the question is what lets a finished test be
             * reported part by part instead of as a single number.
             */
            partTitle: question.group,
            reviewLesson: question.reviewLesson,
            block: question.block,
            elementId: question.elementId,
            orderIndex: index,
          };

          await tx.question.upsert({
            where: { id: question.id },
            create: { id: question.id, ...data },
            update: data,
          });
        }
      }
    });

    const preview = await this.preview(courseId, moduleId, csv, mode);
    return { ...preview, problems, unusable, created, updated };
  }

  private async buildPlan(
    courseId: string,
    moduleId: string,
    csv: string,
    mode: QuizMode,
  ) {
    const module = await this.prisma.courseModule.findFirst({
      where: { id: moduleId, courseId },
    });
    if (!module) {
      throw new NotFoundException(
        `Модуль з id ${moduleId} не знайдено або не належить курсу`,
      );
    }

    const { questions, elements, problems } = parseQuestionCsv(csv);

    /** A question the graders cannot mark would be a dead end for the student. */
    const unusable = questions
      .map((question) => ({
        id: question.id,
        reasons: validateQuestion({
          id: question.id,
          type: question.type,
          payload: {
            ...(question.options.length > 0 && { options: question.options }),
            ...((question as { tokens?: string[] }).tokens && {
              tokens: (question as { tokens?: string[] }).tokens,
            }),
          },
          acceptedAnswers: question.acceptedAnswers,
        }),
      }))
      .filter((entry) => entry.reasons.length > 0);

    const unusableIds = new Set(unusable.map((entry) => entry.id));
    const usable = questions.filter(
      (question) => !unusableIds.has(question.id),
    );

    const groups =
      mode === QuizMode.test
        ? [{ group: TEST_MATERIAL_TITLE, questions: usable, elements }]
        : groupQuestions(usable, elements);

    const existing = await this.prisma.courseMaterial.findMany({
      where: {
        moduleId,
        type: { in: [CourseMaterialType.quiz, CourseMaterialType.practice] },
      },
      select: { id: true, title: true },
    });
    const idByTitle = new Map(
      existing.map((material) => [material.title, material.id]),
    );

    const plan = groups
      .filter((entry) =>
        /**
         * A lesson is kept when there is anything in it for a student to do.
         *
         * It used to need a question, and so a lesson of nothing but a text to read, a recording
         * and a spoken task was dropped in silence: it appeared in no preview and nothing was
         * written, and the author had to notice its absence herself. That was true of `REC` and
         * `WRITE` lessons long before spoken tasks existed.
         *
         * A test is the exception and still has to have questions. A test is its questions, and
         * an empty one sitting in a student's list reads as a course that is broken rather than
         * as one still being written.
         */
        mode === QuizMode.test
          ? entry.questions.length > 0
          : entry.questions.length > 0 || entry.elements.length > 0,
      )
      .map((entry) => ({
        title: entry.group,
        existingMaterialId: idByTitle.get(entry.group) ?? null,
        questions: entry.questions as ParsedQuestion[],
        elements: entry.elements,
      }));

    return { plan, problems, unusable };
  }
}
