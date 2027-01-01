import { useRef, useState, type CSSProperties, type FC, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ArrowRight,
  BookOpen,
  Check,
  Download,
  FileText,
  Headphones,
  PenLine,
  Play,
  X,
} from 'lucide-react';
import { mediaUrl } from '@/helpers/mediaUrl';
import AnimatedProgressBar from '../shared/AnimatedProgressBar';
import VocabularyFlashcard from '../VocabularyDemo/VocabularyFlashcard';

/**
 * Прев'ю кроків: те саме, що людина побачить на платформі, і там, де це має сенс, воно
 * справді працює - варіанти натискаються, картка словника перевертається.
 *
 * Німецькі рядки написані тут, а не в перекладах: це зразок німецької, і в українській та
 * англійській версії сайту він однаковий.
 */

/**
 * Справжній урок із курсу A2.1, цілком. Фільм віддає Cloudinary, як і історію Діми:
 * причини ті самі й записані в PlatformPreview.tsx - трафік Render і якість одного
 * самостійно розміщеного H.264.
 *
 * Тут, на відміну від історії Діми, джерело одне. Ту саму пару виміряли й на цьому
 * файлі: H.264 - 12,5 МБ, AV1 - 11,9 МБ. П'ять відсотків, бо запис екрана вже знятий
 * на низькому бітрейті, і другий монтаж п'ятихвилинного відео цього не вартий.
 *
 * `w_1280,c_limit` - бо панель прев'ю ніде не ширша за 1280 точок, а майстер 1806
 * точок завширшки означав би 17 МБ замість 12,5 МБ рівно ні за що.
 *
 * Фільм замінюють, а не правлять: щоб викласти новий монтаж, вантаж його як
 * `landing/lesson-imperativ-v2` і зміни тут номер. Посилання Cloudinary незмінні для
 * кожного public id, тож старий монтаж дограє тому, хто дивиться просто зараз.
 */
const LESSON_VIDEO_SRC = mediaUrl(
  'film/lesson-imperativ-v1.mp4',
  'https://res.cloudinary.com/cp84c1oz/video/upload/w_1280,c_limit,q_auto/landing/lesson-imperativ-v1.mp4',
);

/** Постер лежить у нас: 30 КБ, і потрібен ще до того, як хтось натисне play. */
const LESSON_POSTER_SRC = '/assets/film/lesson-imperativ-v1.webp';

/** Висота смужок у прикладі запису, у відсотках. Малюнок голосу, а не справжній звук. */
const WAVEFORM = [
  22, 46, 80, 58, 96, 68, 38, 88, 52, 74, 30, 62, 84, 44, 66, 26, 54, 92, 70, 40, 82, 50, 34, 76,
  60, 98, 42, 72, 28, 64, 86, 48, 56, 90, 36, 68, 24, 78, 44, 32,
] as const;

/** Скільки смужок видно на телефоні: решта з'являються з sm і ширше. */
const MOBILE_BARS = 22;

const LABEL =
  'text-[0.7rem] font-bold tracking-[0.12em] text-[var(--color-text-secondary)] uppercase';

const PANE =
  'rounded-2xl border border-[var(--opacity-neutral-darkest-15)] bg-[var(--color-neutral-white)] p-4';

export type PreviewProps = {
  /** Кнопка «Далі» на останній вправі веде до наступного кроку, а не в нікуди. */
  onNextStep?: () => void;
};

const Waveform = ({ still = false }: { still?: boolean }) => (
  <div
    className={[
      'flex h-8 min-w-0 flex-1 items-center justify-between gap-[2px]',
      still ? '' : 'buero-wave buero-wave--playing',
    ]
      .filter(Boolean)
      .join(' ')}
    aria-hidden
  >
    {WAVEFORM.map((height, index) => (
      <span
        key={index}
        style={{ height: `${height}%`, '--bar-delay': `${(index % 12) * 85}ms` } as CSSProperties}
        className={[
          'min-h-[3px] w-[3px] shrink-0 rounded-full',
          index >= MOBILE_BARS ? 'hidden sm:block' : '',
          still
            ? 'bg-[var(--color-text-secondary)]/30'
            : 'buero-wave-bar bg-[var(--color-burnt-siena-base)]',
        ]
          .filter(Boolean)
          .join(' ')}
      />
    ))}
  </div>
);

const PlayDot = ({ muted = false }: { muted?: boolean }) => (
  <span
    className={[
      'flex h-9 w-9 shrink-0 items-center justify-center rounded-full',
      muted
        ? 'border border-[var(--opacity-neutral-darkest-15)] text-[var(--color-text-secondary)]'
        : 'bg-[var(--color-burnt-siena-base)] text-white shadow-[0_6px_16px_-8px_rgba(249,84,39,0.9)]',
    ].join(' ')}
    aria-hidden
  >
    <Play size={14} strokeWidth={2.5} fill="currentColor" />
  </span>
);

/* ─── 01. Відеоурок ─────────────────────────────────────────────────────── */

const WatchPreview: FC<PreviewProps> = () => {
  const { t } = useTranslation();
  const [playing, setPlaying] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);

  const start = () => {
    setPlaying(true);
    void videoRef.current?.play();
  };

  return (
    <div className="flex flex-col gap-3">
      {/* Пропорція майстра, 1806 на 1080: інакше кадр або ріжеться, або висить у полях. */}
      <div className="relative aspect-[1806/1080] overflow-hidden rounded-2xl bg-[var(--color-cod-gray-base)]">
        <video
          ref={videoRef}
          className="h-full w-full object-contain"
          poster={LESSON_POSTER_SRC}
          controls={playing}
          playsInline
          /*
           * 12 МБ, яких більшість відвідувачів не вмикає ніколи, і лежать вони на
           * чужому хості: `none` заощаджує ще й з'єднання з Cloudinary. Постер - окремі
           * 30 КБ звідси, тож крок виглядає готовим і без жодного байта фільму.
           */
          preload="none"
          onPlay={() => setPlaying(true)}
          onEnded={() => setPlaying(false)}
        >
          <source src={LESSON_VIDEO_SRC} type="video/mp4" />
        </video>

        {playing ? null : (
          <>
            {/*
             * Кнопка - весь кадр, а не тільки кружок: людина цілиться у відео, і
             * промах по кружку не має означати «нічого не сталося».
             */}
            <button
              type="button"
              onClick={start}
              aria-label={t('landing.previewLessonPlay')}
              className="absolute inset-0 flex items-center justify-center focus-visible:ring-2 focus-visible:ring-[var(--color-burnt-siena-base)] focus-visible:outline-none"
            >
              <span className="flex h-14 w-14 items-center justify-center rounded-full bg-[var(--color-burnt-siena-base)] text-white ring-8 ring-black/10 transition-transform duration-200 hover:scale-105">
                <Play size={22} strokeWidth={2.5} fill="currentColor" aria-hidden />
              </span>
            </button>
            <span className="pointer-events-none absolute right-4 bottom-4 rounded-full bg-black/55 px-2.5 py-1 text-[0.75rem] font-semibold text-white/85 tabular-nums">
              5:13
            </span>
          </>
        )}
      </div>

      {/*
       * Конспект стоїть під плеєром, бо на платформі він стоїть саме там: матеріали
       * уроку лежать під відео, і людина має побачити, що з уроку лишається щось,
       * що можна забрати з собою.
       */}
      <div className={`flex items-center gap-3 ${PANE}`}>
        <span
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--color-burnt-siena-lightest)] text-[var(--color-burnt-siena-dark)]"
          aria-hidden
        >
          <FileText size={17} strokeWidth={2.25} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[0.9rem] font-semibold text-[var(--color-cod-gray-base)]">
            {t('landing.previewHandoutTitle')}
          </span>
          <span className="block text-[0.78rem] text-[var(--color-text-secondary)]">
            {t('landing.previewHandoutMeta')}
          </span>
        </span>
        <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[var(--opacity-neutral-darkest-15)] px-2.5 py-1.5 text-[0.8rem] font-semibold text-[var(--color-cod-gray-base)] sm:px-3">
          <Download size={14} strokeWidth={2.5} aria-hidden />
          <span className="sr-only sm:not-sr-only">{t('landing.previewHandoutAction')}</span>
        </span>
      </div>

      <p className="text-[0.85rem] leading-[1.5] text-[var(--color-text-secondary)]">
        {t('landing.previewLessonNote')}
      </p>
    </div>
  );
};

/* ─── 02. Вправи ────────────────────────────────────────────────────────── */

type Answer = { text: string; correct?: boolean };

const EXERCISES = [
  {
    key: 'grammatik',
    Icon: PenLine,
    labelKey: 'previewGrammarLabel',
    done: 2,
    prompt: 'Ich ___ einen Kaffee, bitte.',
    answers: [{ text: 'nehme', correct: true }, { text: 'nimmst' }, { text: 'nehmen' }],
  },
  {
    key: 'lesen',
    Icon: BookOpen,
    labelKey: 'previewReadingLabel',
    done: 3,
    text: 'Das Café Löwe öffnet montags um 8 Uhr. Am Sonntag ist es geschlossen.',
    prompt: 'Wann ist das Café geschlossen?',
    answers: [{ text: 'Am Sonntag', correct: true }, { text: 'Am Montag' }],
  },
  {
    key: 'horen',
    Icon: Headphones,
    labelKey: 'previewListeningLabel',
    done: 1,
    audio: true,
    prompt: 'Was bestellt die Frau?',
    answers: [{ text: 'Einen Kaffee', correct: true }, { text: 'Einen Tee' }],
  },
] as const;

type ExerciseKey = (typeof EXERCISES)[number]['key'];

/**
 * Варіант відповіді, який справді натискається.
 *
 * Поки не натиснули - усі однакові: показати правильний наперед означало б показати не
 * вправу, а її розв'язок. Після натискання видно і те, що обрали, і те, що було правильно,
 * бо вправа, яка каже лише «ні», нічого не вчить.
 */
const AnswerButton: FC<{ answer: Answer; picked: string | null; onPick: () => void }> = ({
  answer,
  picked,
  onPick,
}) => {
  const { t } = useTranslation();
  const answered = picked !== null;
  const chosen = picked === answer.text;
  const reveal = answered && (chosen || answer.correct);

  return (
    <li>
      <button
        type="button"
        onClick={onPick}
        aria-pressed={chosen}
        className={[
          'flex w-full items-center justify-between gap-3 rounded-xl border px-3 py-2 text-left text-[0.9rem] transition-colors duration-200',
          'focus-visible:ring-2 focus-visible:ring-[var(--color-burnt-siena-base)] focus-visible:outline-none',
          /* Ті самі кольори, що в уроці: зелений - правильно, червоний - ні. */
          reveal && answer.correct
            ? 'border-[var(--color-success-text)]/40 bg-[var(--color-success-soft)] font-semibold text-[var(--color-success-text)]'
            : '',
          reveal && !answer.correct
            ? 'border-[var(--color-error)] bg-[var(--color-error-soft)] text-[var(--color-error)]'
            : '',
          !reveal
            ? 'border-[var(--opacity-neutral-darkest-15)] text-[var(--color-text-primary)] hover:border-[var(--color-burnt-siena-base)]/50'
            : '',
        ]
          .filter(Boolean)
          .join(' ')}
      >
        <span lang="de">{answer.text}</span>
        {reveal ? (
          <span className="flex shrink-0 items-center gap-1.5 text-[0.75rem] font-semibold">
            <span className="sr-only">
              {answer.correct ? t('landing.previewCorrect') : t('landing.previewWrong')}
            </span>
            {answer.correct ? (
              <Check size={16} strokeWidth={2.75} aria-hidden />
            ) : (
              <X size={16} strokeWidth={2.75} aria-hidden />
            )}
          </span>
        ) : null}
      </button>
    </li>
  );
};

/**
 * Оболонка однієї вправи.
 *
 * Смуга зверху і «Далі» знизу - не прикраса: у блоці вісім питань, і без них людина бачить
 * одне питання посеред порожнечі, а не крок, який десь починається й десь закінчується.
 */
const ExercisePane: FC<{
  label: string;
  done: number;
  onNext: () => void;
  children: ReactNode;
}> = ({ label, done, onNext, children }) => {
  const { t } = useTranslation();
  const total = 8;

  return (
    <div className={`flex flex-col gap-3 ${PANE}`}>
      <div>
        <p className="flex items-center justify-between gap-3 text-[0.8rem] text-[var(--color-text-secondary)]">
          {label}
          <span className="shrink-0 tabular-nums">
            {t('landing.previewQuestionOf', { current: done, total })}
          </span>
        </p>
        <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-[var(--color-surface-section)]">
          <span
            className="block h-full rounded-full bg-[var(--color-burnt-siena-base)] transition-[width] duration-500"
            style={{ width: `${(done / total) * 100}%` }}
          />
        </div>
      </div>

      {children}

      <p className="mt-1 flex justify-end">
        <button
          type="button"
          onClick={onNext}
          className="inline-flex items-center gap-2 rounded-full bg-[var(--color-cod-gray-base)] px-5 py-2 text-[0.85rem] font-semibold text-white transition-transform duration-200 hover:-translate-y-0.5 focus-visible:ring-2 focus-visible:ring-[var(--color-burnt-siena-base)] focus-visible:outline-none"
        >
          {t('landing.previewNext')}
          <ArrowRight size={15} strokeWidth={2.5} aria-hidden />
        </button>
      </p>
    </div>
  );
};

const PractisePreview: FC<PreviewProps> = ({ onNextStep }) => {
  const { t } = useTranslation();
  const [open, setOpen] = useState<ExerciseKey>('grammatik');
  const [picked, setPicked] = useState<Record<string, string | null>>({});

  const exercise = EXERCISES.find((item) => item.key === open) ?? EXERCISES[0];
  const index = EXERCISES.findIndex((item) => item.key === open);

  /** Остання вправа веде далі по кроках: демо має закінчуватися, а не впиратися. */
  const goNext = () => {
    const next = EXERCISES[index + 1];
    if (next) {
      setOpen(next.key);
      return;
    }
    onNextStep?.();
  };

  return (
    <div className="flex flex-col gap-4">
      <div
        className="flex flex-wrap gap-2"
        role="group"
        aria-label={t('landing.previewBlocksAria')}
      >
        {EXERCISES.map(({ key, Icon }) => {
          const active = key === open;
          return (
            <button
              key={key}
              type="button"
              onClick={() => setOpen(key)}
              aria-pressed={active}
              className={[
                'inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-[0.85rem] font-semibold transition-colors',
                'focus-visible:ring-2 focus-visible:ring-[var(--color-burnt-siena-base)] focus-visible:outline-none',
                active
                  ? 'border-transparent bg-[var(--color-cod-gray-base)] text-white'
                  : 'border-[var(--opacity-neutral-darkest-15)] text-[var(--color-text-secondary)] hover:text-[var(--color-cod-gray-base)]',
              ].join(' ')}
            >
              <Icon size={15} strokeWidth={2.25} aria-hidden />
              {t(`practice.blocks.${key}.title`)}
            </button>
          );
        })}
      </div>

      <div key={open} className="buero-fade-up buero-fade-up--visible">
        <ExercisePane
          label={t(`landing.${exercise.labelKey}`)}
          done={exercise.done}
          onNext={goNext}
        >
          <div>
            {'text' in exercise && exercise.text ? (
              <p
                className="mb-3 rounded-xl bg-[var(--color-surface-section)] p-3 text-[0.9rem] leading-[1.6] text-[var(--color-text-primary)]"
                lang="de"
              >
                {exercise.text}
              </p>
            ) : null}

            {'audio' in exercise && exercise.audio ? (
              <div className="mb-3 flex items-center gap-3 rounded-2xl bg-[var(--color-surface-section)] px-3 py-2.5">
                <PlayDot />
                <Waveform still />
                <span className="shrink-0 text-[0.75rem] text-[var(--color-text-secondary)] tabular-nums">
                  0:38
                </span>
              </div>
            ) : null}

            <p className="text-[1rem] text-[var(--color-text-primary)]" lang="de">
              {exercise.prompt}
            </p>

            <ul className="mt-3 flex list-none flex-col gap-2 p-0">
              {exercise.answers.map((answer) => (
                <AnswerButton
                  key={answer.text}
                  answer={answer}
                  picked={picked[exercise.key] ?? null}
                  onPick={() => setPicked((prev) => ({ ...prev, [exercise.key]: answer.text }))}
                />
              ))}
            </ul>
          </div>
        </ExercisePane>
      </div>
    </div>
  );
};

/* ─── 03. Sprechen ──────────────────────────────────────────────────────── */

const SPOKEN_FIXES = [
  { wrong: 'ich habe', right: 'habe ich' },
  { wrong: 'ein', right: 'einen' },
] as const;

/**
 * Виправлення в рядку: правильне слово стоїть над закресленим.
 *
 * Тільки з sm і ширше. На вузькому екрані рядок переноситься по два-три слова, і напис, що
 * висить над ним, падає просто в сусідній рядок - виходить каша. Там виправлення
 * перелічені під реченням списком, і це читається так само ясно.
 */
const Fix = ({ wrong, right }: { wrong: string; right: string }) => (
  <span className="relative inline-block">
    <span className="absolute -top-[1.15em] left-1/2 hidden -translate-x-1/2 text-[0.75rem] leading-none font-bold whitespace-nowrap text-[var(--color-burnt-siena-dark)] sm:block">
      {right}
    </span>
    <s className="text-[var(--color-text-secondary)] [text-decoration-color:var(--color-primary)] [text-decoration-thickness:2px]">
      {wrong}
    </s>
  </span>
);

const SpeakPreview: FC<PreviewProps> = () => {
  const { t } = useTranslation();

  return (
    <div className={`flex flex-col gap-3 ${PANE}`}>
      <div>
        <p className={LABEL}>{t('landing.practiceSpeakingYours')}</p>
        <div className="mt-2 flex items-center gap-3 rounded-2xl rounded-bl-md bg-[var(--color-burnt-siena-lightest)]/60 px-3 py-2.5">
          <PlayDot />
          <Waveform />
          <span className="shrink-0 text-[0.75rem] text-[var(--color-text-secondary)] tabular-nums">
            0:14
          </span>
        </div>
      </div>

      <div className="border-t border-[var(--opacity-neutral-darkest-15)] pt-3">
        <p className={LABEL}>{t('landing.practiceSpeakingBreakdown')}</p>
        <p
          className="mt-2 text-[0.9rem] leading-[1.7] text-[var(--color-text-primary)] sm:mt-5 sm:leading-[2.6]"
          lang="de"
        >
          Gestern <Fix wrong="ich habe" right="habe ich" /> mit dem Arzt gesprochen und ich habe{' '}
          <Fix wrong="ein" right="einen" /> Termin bekommen.
        </p>

        <ul className="mt-3 flex list-none flex-col gap-1.5 p-0 sm:hidden">
          {SPOKEN_FIXES.map(({ wrong, right }) => (
            <li key={wrong} className="flex items-center gap-2 text-[0.85rem]" lang="de">
              <s className="text-[var(--color-text-secondary)] [text-decoration-color:var(--color-primary)]">
                {wrong}
              </s>
              <ArrowRight
                size={14}
                strokeWidth={2.5}
                className="shrink-0 text-[var(--color-text-secondary)]"
                aria-hidden
              />
              <span className="font-semibold text-[var(--color-burnt-siena-dark)]">{right}</span>
            </li>
          ))}
        </ul>
      </div>

      <div className="border-t border-[var(--opacity-neutral-darkest-15)] pt-3">
        <p className={LABEL}>{t('landing.practiceSpeakingReplyLabel')}</p>
        <div className="mt-2 flex items-end gap-2">
          <span
            aria-hidden
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--color-burnt-siena-lightest)] text-[0.7rem] font-bold text-[var(--color-burnt-siena-dark)]"
          >
            FB
          </span>
          <p
            className="rounded-2xl rounded-bl-md bg-[var(--color-surface-section)] px-3 py-2 text-[0.88rem] leading-[1.45] text-[var(--color-text-primary)]"
            lang="de"
          >
            Sehr gut! Und wann genau ist der Termin?
          </p>
        </div>
      </div>
    </div>
  );
};

/* ─── 04. Schreiben ─────────────────────────────────────────────────────── */

const WRITING_CRITERIA = [
  { key: 'practiceWritingCriterionOne', earned: true },
  { key: 'practiceWritingCriterionTwo', earned: true },
  { key: 'practiceWritingCriterionThree', earned: false },
] as const;

const WritePreview: FC<PreviewProps> = () => {
  const { t } = useTranslation();

  return (
    <div className="flex flex-col gap-3">
      {/* Спершу лист, і написаний від руки: це те, що зробила людина, а не те, що зробила платформа. */}
      <div className={PANE}>
        <p className={LABEL}>{t('landing.previewLetterLabel')}</p>
        <p
          className="mt-3 font-[family-name:var(--font-hand)] text-[1.45rem] leading-[1.45] text-[var(--color-cod-gray-base)]"
          lang="de"
        >
          Sehr geehrte Frau Berg Ich schreibe Ihnen wegen des Termins.
        </p>
      </div>

      <div className={PANE}>
        <p className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2 text-[0.85rem] font-semibold text-[var(--color-cod-gray-base)]">
            <Check
              size={15}
              strokeWidth={2.75}
              className="shrink-0 text-[var(--color-burnt-siena-dark)]"
              aria-hidden
            />
            {t('landing.practiceWritingChecked')}
          </span>
          <span className="rounded-full bg-[var(--color-burnt-siena-lightest)] px-3 py-1 text-[0.8rem] font-bold text-[var(--color-burnt-siena-dark)] ring-1 ring-[var(--color-burnt-siena-base)]/25">
            {t('landing.practiceWritingScore')}
          </span>
        </p>

        <ul className="mt-3 flex list-none flex-col gap-2 p-0">
          {WRITING_CRITERIA.map(({ key, earned }) => (
            <li key={key} className="flex items-start gap-2 text-[0.85rem] leading-[1.4]">
              {earned ? (
                <Check
                  size={15}
                  strokeWidth={2.75}
                  className="mt-[3px] shrink-0 text-[var(--color-burnt-siena-dark)]"
                  aria-hidden
                />
              ) : (
                <X
                  size={15}
                  strokeWidth={2.75}
                  className="mt-[3px] shrink-0 text-[var(--color-text-secondary)]"
                  aria-hidden
                />
              )}
              <span
                className={
                  earned
                    ? 'text-[var(--color-text-primary)]'
                    : 'text-[var(--color-text-secondary)] line-through decoration-[var(--opacity-neutral-darkest-15)]'
                }
              >
                {t(`landing.${key}`)}
              </span>
            </li>
          ))}
        </ul>

        <div className="mt-3 border-t border-[var(--opacity-neutral-darkest-15)] pt-3">
          <p className={LABEL}>{t('landing.practiceWritingFixLabel')}</p>
          <p className="mt-1 text-[0.85rem] leading-[1.5] text-[var(--color-text-primary)]">
            {t('landing.practiceWritingFix')}
          </p>
        </div>
      </div>
    </div>
  );
};

/* ─── 05. Словник і прогрес ─────────────────────────────────────────────── */

const ReviewPreview: FC<PreviewProps> = () => {
  const { t } = useTranslation();

  return (
    <div className="flex flex-col gap-4">
      {/* Та сама картка, що й була окремим блоком на сторінці: її перевертають. */}
      <div className="flex justify-center">
        <VocabularyFlashcard />
      </div>

      <div className={PANE}>
        <p className={LABEL}>{t('landing.progressPreviewLabel')}</p>
        <p className="mt-2 text-[0.95rem] text-[var(--color-text-primary)]">
          {t('landing.progressPercent')}
        </p>
        <AnimatedProgressBar value={78} className="mt-3" delayMs={120} />
        <p className="mt-2 text-[0.85rem] text-[var(--color-text-secondary)]">
          {t('landing.progressLessons')}
        </p>
      </div>
    </div>
  );
};

export const STEP_PREVIEWS = {
  watch: WatchPreview,
  practise: PractisePreview,
  speak: SpeakPreview,
  write: WritePreview,
  review: ReviewPreview,
} as const;

export type StepKey = keyof typeof STEP_PREVIEWS;
