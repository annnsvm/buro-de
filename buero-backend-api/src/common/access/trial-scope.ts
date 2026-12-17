import { PrismaService } from "../../prisma/prisma.service";
import { PUBLISHED } from "../content/published";

/**
 * How many modules from the start of a course a trial opens, when the course says nothing.
 *
 * Two, because module 0 carries the "how to study on this course" instructions and module 1
 * is the first real teaching module, so a trial has to cover both to be worth anything. It is
 * the column's default as well, which is why every course that existed before the column did
 * keeps the access it had.
 *
 * It is only the default. The number that decides anything is `course.trialModuleCount`, and
 * it belongs to the course because the right answer depends on how long the course is: two
 * modules out of nine is a sample, two out of two is the course given away. Read it through
 * `getTrialModuleIds` rather than reaching for this constant.
 */
export const DEFAULT_TRIAL_FREE_MODULES = 2;

/**
 * Ids of the modules a trial opens, in display order.
 *
 * Positional on purpose - nothing has to be flagged per module - which also means reordering
 * modules silently moves the free boundary. That, and the fact that the count now varies by
 * course, is the whole reason this lookup lives in one place instead of being repeated in
 * every service that enforces access.
 *
 * An empty result means a trial opens nothing, and every caller must read it that way. It is
 * not "no restriction": a course whose count is 0 sells from the first module, and a guard
 * that skipped the check on an empty list would hand such a course over in full.
 */
export const getTrialModuleIds = async (
  prisma: PrismaService,
  courseId: string,
): Promise<string[]> => {
  const course = await prisma.course.findUnique({
    where: { id: courseId },
    select: { trialModuleCount: true },
  });
  const count = course?.trialModuleCount ?? DEFAULT_TRIAL_FREE_MODULES;
  if (count <= 0) return [];

  const modules = await prisma.courseModule.findMany({
    where: { courseId },
    orderBy: { orderIndex: "asc" },
    take: count,
    select: { id: true },
  });
  return modules.map((mod) => mod.id);
};

/**
 * Everything a trial opens: whole modules, and possibly the first lessons of the next one.
 *
 * `moduleIds` are the modules a trial may enter - the free ones and, when the course opens
 * some lessons beyond them, the module those lessons sit in. `partial` names that module and
 * the materials of it that are open. A module in `moduleIds` but not `partial` is open in full.
 *
 * A lesson is a material with no parent, counted in display order among the published ones;
 * whatever hangs under it (its practice) opens with it. Drafts never count, so publishing a
 * lesson earlier in the module moves the boundary - the same positional rule as for modules.
 */
export type TrialScope = {
  moduleIds: string[];
  partial: { moduleId: string; materialIds: ReadonlySet<string> } | null;
};

export const getTrialScope = async (
  prisma: PrismaService,
  courseId: string,
): Promise<TrialScope> => {
  const course = await prisma.course.findUnique({
    where: { id: courseId },
    select: { trialModuleCount: true, trialLessonCount: true },
  });
  const moduleCount = Math.max(
    0,
    course?.trialModuleCount ?? DEFAULT_TRIAL_FREE_MODULES,
  );
  const lessonCount = Math.max(0, course?.trialLessonCount ?? 0);
  if (moduleCount === 0 && lessonCount === 0) return { moduleIds: [], partial: null };

  const modules = await prisma.courseModule.findMany({
    where: { courseId },
    orderBy: { orderIndex: "asc" },
    take: moduleCount + (lessonCount > 0 ? 1 : 0),
    select: { id: true },
  });
  const full = modules.slice(0, moduleCount).map((mod) => mod.id);
  const next = lessonCount > 0 ? modules[moduleCount] : undefined;
  if (!next) return { moduleIds: full, partial: null };

  const materials = await prisma.courseMaterial.findMany({
    where: { moduleId: next.id, ...PUBLISHED },
    orderBy: { orderIndex: "asc" },
    select: { id: true, parentMaterialId: true },
  });
  const lessons = materials
    .filter((mat) => mat.parentMaterialId === null)
    .slice(0, lessonCount)
    .map((mat) => mat.id);
  if (lessons.length === 0) return { moduleIds: full, partial: null };
  const open = new Set(lessons);
  for (const mat of materials) {
    if (mat.parentMaterialId !== null && open.has(mat.parentMaterialId)) open.add(mat.id);
  }
  return {
    moduleIds: [...full, next.id],
    partial: { moduleId: next.id, materialIds: open },
  };
};

/** Whether a trial may read this material, given the scope above. */
export const trialOpensMaterial = (
  scope: TrialScope,
  moduleId: string,
  materialId: string,
): boolean => {
  if (!scope.moduleIds.includes(moduleId)) return false;
  if (scope.partial?.moduleId !== moduleId) return true;
  return scope.partial.materialIds.has(materialId);
};

/**
 * A trial does not expire. Registering is the only thing it asks for, and after that
 * the opening modules stay open indefinitely - it is a standing free tier, not a
 * countdown to a purchase. Nothing reads user_course_access.trial_ends_at any more;
 * the column is left in place in case a time-limited promotion is ever wanted.
 */
