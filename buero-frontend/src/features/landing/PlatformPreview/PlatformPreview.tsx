import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, Volume2 } from 'lucide-react';
import { Container, Section, SectionTitle, Text, Title } from '@/components/layout';
import { Icon } from '@/components/ui';
import { ICON_NAMES } from '@/helpers/iconNames';
import { mediaUrl } from '@/helpers/mediaUrl';
import AnimatedProgressBar from '../shared/AnimatedProgressBar';
import AssetImage from '../shared/AssetImage';
import Reveal from '../shared/Reveal';

/**
 * The film comes from Cloudinary, which this project already uses for course covers and
 * lesson audio. Two measured reasons, not a preference.
 *
 * Bandwidth: Render's Hobby plan includes 5 GB of outbound traffic a month and bills
 * $0.15/GB beyond it, so a 20 MB film served by us runs out after roughly 230 plays.
 * The Cloudinary account is on the free plan - 25 credits, about 25 GB - and was 3% used.
 *
 * Quality: one self-hosted file has to be H.264 to play everywhere, and at this size
 * H.264 is the weakest choice there is. Measured as SSIM over the whole film against the
 * 1080p master, the 22 MB H.264 cut this block used to ship scores 0.9778, while the AV1
 * Cloudinary returns scores 0.9807 at 14.3 MB - better, at two thirds of the bytes.
 *
 * The codec is named outright because `f_auto` does not do this job: asked for the same
 * film with Chrome's and Safari's user agents, it answered both with H.264. So the
 * browser chooses instead - it plays the first <source> whose `type` it understands.
 *
 * A film gets replaced, not edited, so the public id carries a version: to publish a new
 * cut, upload it as `dima-story-v2` and bump FILM_ID. Cloudinary's URLs are immutable per
 * public id, so the old cut keeps working for anyone mid-play and nothing has to expire.
 */
const CLOUDINARY_BASE = 'https://res.cloudinary.com/cp84c1oz/video/upload';
const FILM_ID = 'landing/dima-story-v1';

/*
 * Since December 2026 the same two cuts are also on Bunny, and VITE_MEDIA_URL switches to
 * them. They are copies of what Cloudinary returned, so the codec string below holds for both.
 * To publish a new cut there, upload it under a new name and change it here.
 */

/**
 * In order of preference. The browser plays the first entry whose `type` it understands,
 * so AV1 goes to everything modern and H.264 catches the rest with no gap in between.
 *
 * `type` has to carry the whole codec string. Chrome answers
 * `canPlayType('video/mp4; codecs="av01"')` with an empty string, so an abbreviated one
 * would make it skip AV1 silently and fall through to the 27 MB file. The values here
 * were read off the file Cloudinary actually returns: AV1 Main profile, level 4.0, 8-bit.
 *
 * VP9 would belong between the two - it is the one codec that helps a Mac Safari too old
 * for AV1 but new enough for WebM, which would get 16 MB instead of 27 MB. It is left out
 * on purpose: H.264 already covers those browsers correctly, and generating a third cut
 * of the film costs about 1.5 of the account's 25 monthly credits for that one slice of
 * people. Worth revisiting if the logs ever show they are a real share of visitors.
 *
 * The last entry stays plain `video/mp4` deliberately. It is the catch-all, and every
 * browser claims that type - which is exactly what a fallback should do.
 */
const STORY_SOURCES = [
  {
    src: mediaUrl(
      'film/dima-story-v1.av1.mp4',
      `${CLOUDINARY_BASE}/vc_av1,q_auto/${FILM_ID}.mp4`,
    ),
    type: 'video/mp4; codecs="av01.0.08M.08"',
  },
  {
    src: mediaUrl('film/dima-story-v1.mp4', `${CLOUDINARY_BASE}/q_auto/${FILM_ID}.mp4`),
    type: 'video/mp4',
  },
] as const;

/**
 * The poster and the captions stay with the app. Both are small, both are wanted before
 * anyone presses play, and serving them from here costs one fewer connection to set up.
 */
const STORY_POSTER_SRC = '/assets/film/dima-story-v1.webp';
const STORY_CAPTIONS_SRC = '/assets/film/dima-story-uk-v1.vtt';

/** Shown instead of the film when the block is rendered without one. */
const POSTER_SRC = '/assets/platform/platform-video-placeholder.webp';

type PlatformPreviewProps = {
  /**
   * `null` renders the block with no film, as it looked before the story landed.
   * A list rather than one URL because the browser, not us, picks the codec it can play.
   */
  sources?: readonly { src: string; type: string }[] | null;
};

const LESSONS = [
  { titleKey: 'platformLesson1', duration: '04:32', done: true },
  { titleKey: 'platformLesson2', duration: '07:15', done: true },
  { titleKey: 'platformLesson3', duration: '03:48', done: false },
  { titleKey: 'platformLesson4', duration: '05:20', done: false },
] as const;

const PlatformDashboard = () => {
  const { t } = useTranslation();

  return (
    <div
      className="absolute inset-0 bg-[var(--color-cod-gray-base)] text-[var(--color-neutral-white)]"
      aria-hidden="true"
    >
      <div className="flex h-full">
        <aside className="hidden w-[34%] flex-col border-r border-white/10 p-5 sm:flex lg:p-6">
          <p className="text-[0.7rem] font-semibold tracking-[0.14em] text-[var(--color-burnt-siena-light)] uppercase">
            {t('landing.platformCourseLabel')}
          </p>
          <p className="mt-2 font-[family-name:var(--font-heading)] text-[1.15rem] font-semibold">
            {t('landing.platformCourseName')}
          </p>
          <p className="mt-1 flex flex-wrap items-baseline gap-x-2.5 text-[0.85rem]">
            <span className="text-white/40">{t('landing.platformModuleNumber')}</span>
            <span className="text-white/65">{t('landing.platformModuleTitle')}</span>
          </p>

          <div className="mt-5">
            <div className="mb-2 flex items-center justify-between text-[0.8rem] text-white/60">
              <span>{t('landing.platformProgressLabel')}</span>
              <span>42%</span>
            </div>
            <AnimatedProgressBar
              value={42}
              delayMs={220}
              trackClassName="h-1.5 rounded-full bg-white/10"
              fillClassName="rounded-full bg-[var(--color-burnt-siena-base)]"
            />
          </div>

          <ul className="mt-6 flex flex-col gap-2">
            {LESSONS.map((lesson) => (
              <li
                key={lesson.titleKey}
                className={[
                  'flex items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-[0.85rem]',
                  lesson.done ? 'bg-white/8' : 'bg-[var(--color-burnt-siena-base)]/25',
                ].join(' ')}
              >
                <span className="flex min-w-0 items-center gap-2">
                  {lesson.done ? (
                    <Check size={14} className="shrink-0 text-[var(--color-burnt-siena-light)]" />
                  ) : (
                    <span className="h-2 w-2 shrink-0 rounded-full bg-[var(--color-burnt-siena-light)]" />
                  )}
                  <span className="truncate">{t(`landing.${lesson.titleKey}`)}</span>
                </span>
                <span className="shrink-0 text-white/45 tabular-nums">{lesson.duration}</span>
              </li>
            ))}
          </ul>

          <div className="mt-auto flex items-center gap-2 rounded-xl border border-white/10 px-3 py-2.5 text-[0.8rem] text-white/70">
            <Volume2 size={14} />
            {t('landing.platformVocabHint')}
          </div>
        </aside>

        <div className="flex flex-1 flex-col p-5 sm:p-7">
          <p className="text-[0.7rem] font-semibold tracking-[0.14em] text-white/45 uppercase">
            {t('landing.platformNowPlaying')}
          </p>
          <p className="mt-2 font-[family-name:var(--font-heading)] text-[1.25rem] font-semibold sm:text-[1.5rem]">
            {t('landing.platformLesson3')}
          </p>
          <p className="mt-1 text-[0.9rem] text-white/50">03:48</p>
          <div className="mt-5 flex-1 rounded-2xl bg-white/8" />
          <AnimatedProgressBar
            value={28}
            delayMs={320}
            className="mt-4"
            trackClassName="h-1.5 rounded-full bg-white/10"
            fillClassName="rounded-full bg-white/50"
          />
        </div>
      </div>
    </div>
  );
};

const PlatformPreview = ({ sources = STORY_SOURCES }: PlatformPreviewProps) => {
  const { t } = useTranslation();
  const videoRef = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  /** An empty list is no film either, so the block never renders a <video> with nothing in it. */
  const hasFilm = Boolean(sources && sources.length > 0);

  const handlePlay = () => {
    if (!hasFilm) return;
    const video = videoRef.current;
    if (!video) return;
    void video.play();
    setPlaying(true);
  };

  return (
    // The small top padding this block used to have was tuned for sitting under WhyBuro,
    // which shares its background. It now follows Pain, so the colour changes at the seam
    // and the heading needs room of its own.
    <Section className="bg-[var(--color-soapstone-base)] pt-14 pb-16 sm:pt-16 sm:pb-20">
      <Container>
        <Reveal className="mx-auto max-w-5xl text-center">
          <div
            aria-hidden="true"
            className="mx-auto mb-5 h-px w-16 bg-[var(--color-burnt-siena-base)]/35 sm:mb-6"
          />
          <SectionTitle label={t('landing.platformSection')} className="mb-3">
            {t('landing.platformSection')}
          </SectionTitle>
          <Title className="mb-3">{t('landing.platformTitle')}</Title>
          <Text label={t('landing.platformSubtitle')} className="mx-auto lg:whitespace-nowrap">
            {t('landing.platformSubtitle')}
          </Text>
        </Reveal>

        <div className="relative mx-auto mt-5 max-w-5xl overflow-hidden rounded-[24px] border border-[var(--opacity-neutral-darkest-15)] shadow-[0_24px_60px_rgba(1,1,1,0.12)] transition-transform duration-500 hover:-translate-y-1 sm:mt-6">
          <div className="relative aspect-video w-full bg-[var(--color-dawn-pink-base)]">
            {hasFilm ? (
              <video
                ref={videoRef}
                /*
                 * `contain`, not `cover`. In the block the box is 16:9 and the film is
                 * 16:9, so the two look identical - but fullscreen hands the element
                 * the whole screen, and on anything that is not 16:9 `cover` fills it
                 * by cutting the sides off the frame.
                 */
                className="h-full w-full object-contain"
                poster={STORY_POSTER_SRC}
                controls={playing}
                playsInline
                // 22 MB of film that most visitors never press play on. The poster is a
                // separate 90 KB image, so the block looks finished without it.
                // The film is 14 MB that most visitors never press play on, and it is
                // on another host, so `none` also saves the DNS and TLS round trip to
                // Cloudinary. The poster is a separate 120 KB image served from here,
                // so the block looks finished without any of it.
                preload="none"
                onEnded={() => setPlaying(false)}
              >
                {(sources ?? []).map((source) => (
                  <source key={source.src} src={source.src} type={source.type} />
                ))}
                <track
                  kind="captions"
                  src={STORY_CAPTIONS_SRC}
                  srcLang="uk"
                  label={t('landing.platformCaptions')}
                  default
                />
              </video>
            ) : (
              <AssetImage
                src={POSTER_SRC}
                alt={t('landing.platformPreviewAlt')}
                className="absolute inset-0 h-full w-full object-cover object-top"
                loading="eager"
                fallback={<PlatformDashboard />}
              />
            )}

            {!playing && (
              /*
               * This chrome used to be a dark scrim with the badge stacked above the
               * button, because it sat over a flat mock of the lesson screen that could
               * take the dimming. The poster is now artwork with its own lettering down
               * the left, so the scrim is gone and the badge has moved into the bottom
               * corner: centred, it landed across Діма's face and fought the pill the
               * poster already carries. Both pieces keep a background of their own, so
               * neither needs the scrim to stay readable.
               */
              <div className="absolute inset-0">
                {/*
                  The button is the whole poster, not just the circle: a person who aims
                  at Діма's face means "play" every bit as much as one who aims at the
                  circle, and missing costs a view. It stays one real <button>, so the
                  keyboard and screen readers get the same single, named control they
                  had before.
                */}
                <button
                  type="button"
                  onClick={handlePlay}
                  disabled={!hasFilm}
                  aria-label={
                    hasFilm ? t('landing.platformPlay') : t('landing.platformComingSoon')
                  }
                  className="group absolute inset-0 flex items-center justify-center disabled:cursor-default"
                >
                  <span className="flex h-16 w-16 items-center justify-center rounded-full bg-[var(--color-burnt-siena-base)] text-white shadow-[0_8px_30px_rgba(231,110,80,0.45)] transition-transform duration-200 group-hover:scale-105 sm:h-20 sm:w-20">
                    <Icon name={ICON_NAMES.PLAY_ARROW} size={32} color="var(--color-white)" />
                  </span>
                </button>
                {/* Sits above the button, so it must not swallow the click it covers. */}
                <p className="pointer-events-none absolute right-2.5 bottom-2.5 rounded-full border border-white/30 bg-black/45 px-2.5 py-0.5 text-[0.6rem] font-semibold tracking-[0.1em] text-white uppercase backdrop-blur-[2px] sm:right-4 sm:bottom-4 sm:px-4 sm:py-1 sm:text-[0.75rem] sm:tracking-[0.14em]">
                  {t('landing.platformWalkthrough')}
                </p>
              </div>
            )}
          </div>
        </div>
      </Container>
    </Section>
  );
};

export default PlatformPreview;
