import { describe, expect, it } from 'vitest';
import {
  findLockedMaterialIds,
  findLockedModuleIds,
  flattenMaterialsInOrder,
  scopeToUnlockedModules,
  type ApiCourseWithTree,
} from '@/pages/CoursePage/coursePageMappers';

/**
 * A trial that opens the intro whole and only the first lessons of module 1.
 *
 * The author chose this because module 1 of A1 is long enough to study for a month on the
 * free tier. The server marks the module open and the lessons past the free ones locked;
 * the page has to keep those out of what can be studied, or "next lesson" would walk into
 * an empty player.
 */
const lesson = (id: string, locked: boolean, parentMaterialId: string | null = null) => ({
  id,
  title: id,
  type: 'video',
  orderIndex: 0,
  parentMaterialId,
  locked,
  content: locked ? null : { youtube_video_id: 'abcdefghijk' },
});

const course = {
  id: 'c1',
  title: 'A1',
  modules: [
    { id: 'm0', title: 'Вступ', orderIndex: 0, locked: false, materials: [lesson('intro', false)] },
    {
      id: 'm1',
      title: 'Модуль 1',
      orderIndex: 1,
      locked: false,
      materials: [lesson('l1', false), lesson('l2', false), lesson('l3', true), lesson('p3', true, 'l3')],
    },
    { id: 'm2', title: 'Модуль 2', orderIndex: 2, locked: true, materials: [lesson('l4', true)] },
  ],
} as unknown as ApiCourseWithTree;

describe('a trial that opens the first lessons of a module', () => {
  it('names the locked lessons of the open module, and only those', () => {
    expect([...findLockedMaterialIds(course)].sort()).toEqual(['l3', 'p3']);
  });

  it('keeps the module itself open', () => {
    expect([...findLockedModuleIds(course)]).toEqual(['m2']);
  });

  it('studies only the free lessons, so "next" stops after the last one', () => {
    const studied = flattenMaterialsInOrder(scopeToUnlockedModules(course)).map(
      (row) => row.material.id,
    );
    expect(studied).toEqual(['intro', 'l1', 'l2']);
  });

  it('finds nothing to lock for a course opened in whole modules', () => {
    const whole = {
      ...course,
      modules: (course.modules ?? []).map((mod) => ({
        ...mod,
        materials: (mod.materials ?? []).map((mat) => ({ ...mat, locked: mod.locked })),
      })),
    } as ApiCourseWithTree;
    expect(findLockedMaterialIds(whole).size).toBe(0);
  });
});
