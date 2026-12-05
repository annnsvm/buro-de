import React from 'react';
import { NavLink } from 'react-router-dom';

import CourseWorkspaceHeader from '@/components/layout/Header/CourseWorkspaceHeader';
import { WorkspaceScrollArea } from '@/components/modal';
import { ROUTES } from '@/helpers/routes';
import type { CourseEditorShellProps } from '@/types/features/courseManagment/CourseEditorComponents.types';

const CourseEditorShell: React.FC<CourseEditorShellProps> = ({
  aside,
  children,
  onRequestOpenCourseStructureMobile,
}) => (
  <div className="flex h-[100vh] overflow-hidden bg-[var(--color-surface-section)]">
    {aside}
    <WorkspaceScrollArea className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex min-w-0 flex-col">
      <CourseWorkspaceHeader
        desktopStart={
          <>
            <NavLink
              to={ROUTES.COURSES}
              className="shrink-0 text-[1.25rem] text-[var(--color-text-primary)] hover:text-[var(--color-primary)]"
            >
              Усі курси
            </NavLink>
            {/**
             * The teacher's other screen, and the only way to reach it: there is no menu
             * for the teacher anywhere on the site, so without this the page could only be
             * opened by typing its address.
             *
             * Drawn as a button rather than as plain text like the link beside it. In a
             * pale header one more word in the same grey is a word nobody finds - which is
             * exactly what happened the first time this was added.
             */}
            <NavLink
              to={ROUTES.TEACHER_STUDENTS}
              className="inline-flex shrink-0 items-center rounded-full bg-[var(--color-primary)] px-4 py-2 text-base font-semibold text-[var(--color-text-on-accent)] transition-colors hover:bg-[var(--color-primary-hover)]"
            >
              Студенти
            </NavLink>
          </>
        }
        renderMobileNav={({ className }) => (
          <nav className={className} aria-label="Навігація редактора курсу">
            <NavLink
              to={ROUTES.COURSES}
              className={({ isActive }) =>
                [
                  'text-lg font-medium transition-colors',
                  isActive
                    ? 'text-[var(--color-primary)]'
                    : 'text-white/95 hover:text-[var(--color-primary)]',
                ].join(' ')
              }
            >
              Усі курси
            </NavLink>
            <NavLink
              to={ROUTES.TEACHER_STUDENTS}
              className={({ isActive }) =>
                [
                  'text-lg font-medium transition-colors',
                  isActive
                    ? 'text-[var(--color-primary)]'
                    : 'text-white/95 hover:text-[var(--color-primary)]',
                ].join(' ')
              }
            >
              Студенти
            </NavLink>
          </nav>
        )}
        onOpenCourseStructure={onRequestOpenCourseStructureMobile}
      />
      {children}
      </div>
    </WorkspaceScrollArea>
  </div>
);

export default CourseEditorShell;
