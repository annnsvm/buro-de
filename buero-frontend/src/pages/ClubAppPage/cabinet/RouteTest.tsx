import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, ArrowRight, GraduationCap } from 'lucide-react';
import { getCoursePath } from '@/helpers/routes';
import { getClubLessonPath } from '@/helpers/clubPath';
import { CLUB_ROUTE_QUESTIONS, buildClubRoute, type ClubRouteAnswers } from '@/helpers/clubRoute';
import { BUTTON, CARD, GHOST_BUTTON, KICKER } from './styles';

type Props = {
  answers: ClubRouteAnswers | null;
  onSave: (answers: ClubRouteAnswers) => Promise<void>;
  open: (url: string) => void;
};

/**
 * «Почни з цього: твій маршрут». Одна картка на питання, як у кабінеті Кэш'ю.
 * Після відповідей - уроки курсу під найближчу потребу і рекомендований курс.
 */
const RouteTest: React.FC<Props> = ({ answers, onSave, open }) => {
  const { t } = useTranslation();
  const [step, setStep] = useState<number | null>(null);
  const [draft, setDraft] = useState<ClubRouteAnswers>({});
  const [saving, setSaving] = useState(false);

  if (step === null && answers) {
    const route = buildClubRoute(answers);
    return (
      <section className={CARD}>
        <p className={KICKER}>{t('clubCab.route.resultTitle')}</p>
        <p className="mt-1 text-sm text-black/60">{t('clubCab.route.resultText')}</p>
        <ol className="mt-3 flex flex-col gap-2">
          {route.lessons.map((lesson, index) => (
            <li key={lesson.materialId}>
              <button
                type="button"
                onClick={() => open(getClubLessonPath(lesson))}
                className="flex w-full items-center gap-3 rounded-2xl bg-[#fffcfa] px-3 py-2.5 text-left text-sm font-semibold"
              >
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--color-accent-primary)] text-xs font-bold text-white">
                  {index + 1}
                </span>
                <span className="flex-1">{lesson.title}</span>
                <span className="rounded-full bg-[#f5ede8] px-2 py-0.5 text-[11px] font-bold text-[var(--color-accent-primary)]">
                  {lesson.course}
                </span>
              </button>
            </li>
          ))}
        </ol>
        <p className="mt-3 rounded-2xl bg-[#f5ede8] px-3 py-2.5 text-sm">
          {t(`clubCab.route.focus.${route.focusKey}`)}
        </p>
        <button
          type="button"
          onClick={() => open(`${getCoursePath(route.courseId)}?from=club`)}
          className={`${BUTTON} mt-3`}
        >
          <GraduationCap size={18} aria-hidden />
          {t('clubCab.route.course')}: {t(`clubApp.${route.courseKey}`)}
        </button>
        <button
          type="button"
          onClick={() => {
            setDraft({});
            setStep(0);
          }}
          className="mt-2 w-full text-center text-sm font-semibold text-black/50"
        >
          {t('clubCab.route.redo')}
        </button>
      </section>
    );
  }

  if (step === null) {
    return (
      <section className={`${CARD} relative overflow-hidden`}>
        <img
          src="/images/club/buroschka-hm.webp"
          alt=""
          width={160}
          height={160}
          className="absolute -top-2 -right-2 h-20 w-20 -rotate-6 object-contain"
        />
        <p className={KICKER}>{t('clubCab.route.title')}</p>
        <p className="mt-2 pr-20 text-base font-semibold">{t('clubCab.route.text')}</p>
        <button type="button" onClick={() => setStep(0)} className={`${BUTTON} mt-4 w-auto px-6`}>
          {t('clubCab.route.start')}
          <ArrowRight size={18} aria-hidden />
        </button>
      </section>
    );
  }

  const question = CLUB_ROUTE_QUESTIONS[step];
  const choose = async (option: string) => {
    const next = { ...draft, [question.key]: option };
    setDraft(next);
    if (step < CLUB_ROUTE_QUESTIONS.length - 1) {
      setStep(step + 1);
      return;
    }
    setSaving(true);
    try {
      await onSave(next);
      setStep(null);
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className={CARD} aria-live="polite">
      <div className="flex items-center justify-between">
        <p className={KICKER}>{t('clubCab.route.step', { n: step + 1 })}</p>
        <div className="flex gap-1" aria-hidden>
          {CLUB_ROUTE_QUESTIONS.map((q, index) => (
            <span
              key={q.key}
              className={`h-1.5 w-5 rounded-full ${index <= step ? 'bg-[var(--color-accent-primary)]' : 'bg-black/10'}`}
            />
          ))}
        </div>
      </div>
      <h3 className="mt-3 text-xl leading-snug font-bold">
        {t(`clubCab.route.questions.${question.key}.q`)}
      </h3>
      <div className="mt-4 flex flex-col gap-2">
        {question.options.map((option) => (
          <button
            key={option}
            type="button"
            disabled={saving}
            onClick={() => void choose(option)}
            className={`${GHOST_BUTTON} justify-start rounded-2xl text-left ${
              draft[question.key] === option ? 'border-[var(--color-accent-primary)]' : ''
            }`}
          >
            {t(`clubCab.route.questions.${question.key}.${option}`)}
          </button>
        ))}
      </div>
      <button
        type="button"
        onClick={() => setStep(step === 0 ? null : step - 1)}
        className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-black/50"
      >
        <ArrowLeft size={16} aria-hidden />
        {t('clubCab.route.back')}
      </button>
    </section>
  );
};

export default RouteTest;
