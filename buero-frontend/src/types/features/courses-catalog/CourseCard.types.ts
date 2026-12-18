import type { ButtonHTMLAttributes } from 'react';

/**
 * The opening offer, exactly as the server worked it out.
 *
 * The card never computes a discount of its own: either the server says there is one, with
 * a real price and a real number of seats left, or there is none and the plain price is
 * shown. A struck-through price is a claim a shop answers for, so there is deliberately no
 * way to make one appear from anything else on the card.
 */
export type OpeningOffer = {
  /** What a buyer pays right now. */
  price: number;
  /** The usual price, the one that gets struck through. */
  fullPrice: number;
  seats: number;
  seatsLeft: number;
};

export type CourseCardProps = {
  variant?: string;
  id: string;
  title: string;
  category: string;
  levelLabel: string;
  badge?: string;
  imageUrl: string;
  imagePriority?: boolean;
  description: string;
  price: string;
  /** Null, or absent, when this course is simply sold at its price. */
  openingOffer?: OpeningOffer | null;
  lessonsCount: number;
  /**
   * Whether what this student holds is a trial rather than the whole course.
   *
   * Answers "what have I got", and is false both for a course that was bought and for one
   * the student has no access to at all. See `trialOnOffer` below for the other question.
   */
  accessIsTrial?: boolean;
  durationHours: number;
  avgVideoLessonMinutes?: number | null;
  /**
   * Whether this is an integration course rather than a language one. It decides which half
   * of the catalogue the course appears in and which tab of "My learning" shows it.
   *
   * It is the only grouping a course carries since the tags were removed: nothing ever
   * showed those to a student, and this was the only work they did.
   */
  isIntegration?: boolean;
  /**
   * The CEFR range the course covers, and its place in the catalogue order. Used by the
   * list to group courses and lay them out as a path; the card itself ignores them.
   */
  level?: string;
  levelTo?: string | null;
  orderIndex?: number;
  rating?: number;
  /**
   * How far through the course the student is. Shown on the "my-learning" variant only,
   * where the question the card has to answer is "where did I get to", not "what is
   * this course". Absent for a course not started.
   */
  progress?: { percent: number; completed: number; total: number } | null;
  isAdded?: boolean;
  /**
   * Whether a free trial is offered on this course.
   *
   * Answers "what is available", which is a different question from `accessIsTrial` - one
   * is about the course, the other about this student - and the two shared the name
   * `hasTrial` until now. It was read as "a trial is on offer" in the catalogue and as
   * "the access I have is a trial" on My learning, so each question has its own name.
   */
  trialOnOffer?: boolean;
  isPublished?: boolean;
  onClick?: () => void;
  modulesCount?: number;
  onCourseDeleted?: () => void;
  onPublicationChange?: () => void;
  dragHandleProps?: ButtonHTMLAttributes<HTMLButtonElement> & {
    ref?: (element: HTMLButtonElement | null) => void;
  };
  isDragging?: boolean;
};
