import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import { Check } from 'lucide-react';
import { Container, Section } from '@/components/layout';
import { Icon } from '@/components/ui';
import { ICON_NAMES } from '@/helpers/iconNames';
import { ROUTES } from '@/helpers/routes';
import { CLUB_TELEGRAM_URL } from '@/helpers/clubLinks';
import { clubApi, type ClubOffer, type ClubPlan } from '@/api/clubApi';
import { WaitlistDialog } from '@/features/waitlist';

/** Номер оплати живе тут, поки людина на WayForPay: той не гарантує, що поверне його в адресі. */
export const CLUB_ORDER_KEY = 'club_order_reference';

const ITEM_KEYS = ['item1', 'item2', 'item3', 'item4'] as const;

/** Порядок тарифів: головний - 3 місяці, поруч пів року з подарунком, місяць останнім. */
const PLAN_ORDER: ClubPlan[] = ['quarter', 'half', 'month'];

/** Скільки засновників отримують 15 хвилин у Zoom. */
const FOUNDER_GIFT_TOTAL = 30;

/** Найменший масштаб: далі текст стає задрібним, і краще вже прокрутити. */
const MIN_FIT_SCALE = 0.5;

/**
 * На комп'ютері сторінка клубу - один екран без прокрутки (Анна, 21.12): лого зверху,
 * підвал знизу, між ними весь блок разом з кнопкою оплати. Міряємо місце між верхом блоку
 * і підвалом, ставимо блок посередині, а якщо він вищий, пропорційно зменшуємо.
 * На телефоні сторінка просто гортається.
 */
/**
 * Над карткою з цінами виглядає Бюрошка. Він може зайти на рівень лого, але не вище краю
 * вікна, тож над блоками лишаємо щонайменше стільки місця.
 */
const MASCOT_RESERVE = 40;

const useFitToViewport = (reserveTop: number, deps: unknown[]) => {
  const outerRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState({ scale: 1, height: 0, available: 0, natural: 0 });

  useLayoutEffect(() => {
    const outer = outerRef.current;
    const inner = innerRef.current;
    if (!outer || !inner) return;

    const measure = () => {
      const natural = inner.offsetHeight;
      if (window.innerWidth < 1024 || natural === 0) {
        setFit({ scale: 1, height: 0, available: 0, natural: 0 });
        return;
      }
      const top = outer.getBoundingClientRect().top + window.scrollY;
      const section = outer.closest('section');
      const padBottom = section ? parseFloat(getComputedStyle(section).paddingBottom) || 0 : 0;
      const footer = document.querySelector('footer');
      const available = Math.floor(
        window.innerHeight - top - padBottom - (footer?.offsetHeight ?? 0),
      );
      const scale = Math.min(1, Math.max(MIN_FIT_SCALE, (available - reserveTop) / natural));
      setFit({ scale, height: scale < 1 ? natural * scale : 0, available, natural });
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(inner);
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return { outerRef, innerRef, fit };
};

const formatEur = (value: number, locale: string) =>
  new Intl.NumberFormat(locale.startsWith('uk') ? 'uk-UA' : 'en-GB', {
    style: 'currency',
    currency: 'EUR',
    maximumFractionDigits: 0,
  }).format(value);

const formatBerlinDate = (iso: string, locale: string) =>
  new Intl.DateTimeFormat(locale.startsWith('uk') ? 'uk-UA' : 'en-GB', {
    timeZone: 'Europe/Berlin',
    day: 'numeric',
    month: 'long',
  }).format(new Date(iso));

/**
 * Сторінка оплати клубу.
 *
 * Акаунт не потрібен: пошта, тариф і на WayForPay. Після оплати людина повертається на
 * /club/welcome, де бот дає їй вхід у групу. Поки продажі не відкриті, сторінка збирає
 * лист очікування, щоб посилання на неї можна було роздавати заздалегідь.
 */
const ClubPage: React.FC = () => {
  const { t, i18n } = useTranslation();
  const locale = i18n.language ?? 'uk';
  const [offer, setOffer] = useState<ClubOffer | null>(null);
  const [offerFailed, setOfferFailed] = useState(false);
  const [email, setEmail] = useState('');
  const [plan, setPlan] = useState<ClubPlan>('quarter');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchParams] = useSearchParams();
  const [renewing, setRenewing] = useState(() => searchParams.get('renew') === '1');

  useEffect(() => {
    clubApi
      .getOffer()
      .then(setOffer)
      .catch(() => setOfferFailed(true));
  }, []);

  const pay = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const { url, order_reference } = await clubApi.checkout({ email: email.trim(), plan });
      try {
        sessionStorage.setItem(CLUB_ORDER_KEY, order_reference);
      } catch {
        void 0;
      }
      window.location.assign(url);
    } catch (err) {
      const status = (err as { response?: { status?: number } })?.response?.status;
      setError(t(status === 403 ? 'clubPage.closedError' : 'clubPage.checkoutError'));
      setSubmitting(false);
    }
  };

  /** Набір закрито: новим - лист очікування, учасникам - форма продовження за кнопкою. */
  const closed = Boolean(offer?.sales_closed);
  const showForm = Boolean(offer && (offer.sales_open || (closed && renewing)));
  const plans = offer ? PLAN_ORDER.filter((key) => typeof offer.prices[key] === 'number') : [];
  const priceOf = (key: ClubPlan) => offer?.prices[key] ?? 0;
  const { outerRef, innerRef, fit } = useFitToViewport(showForm ? MASCOT_RESERVE : 0, [
    offer,
    showForm,
  ]);
  /** Блоки посередині між шапкою й підвалом, але Бюрошці над ними лишається місце. */
  const reserveTop = showForm ? MASCOT_RESERVE : 0;
  const fitTop = fit.available
    ? Math.floor(
        fit.height
          ? reserveTop
          : Math.min(
              fit.available - fit.natural,
              /* +10: знизу блок ще має відступ секції, вирівнюємо до шапки й підвалу */
              Math.max(reserveTop, (fit.available - fit.natural + 10) / 2),
            ),
      )
    : 0;
  /** Купон показуємо, поки діє ціна засновника; коли місця скінчились, він «погашений». */
  const showGift = Boolean(
    offer?.founder && !closed && typeof offer.founder_gift_left === 'number',
  );
  const giftLeft = showGift ? Math.max(0, offer?.founder_gift_left ?? 0) : 0;
  const giftGone = showGift && giftLeft === 0;

  return (
    <Section className="bg-[var(--color-cod-gray-base)] pt-24 pb-20 text-white lg:pt-[5.25rem] lg:pb-4">
      <div
        ref={outerRef}
        style={
          fit.available
            ? {
                height: fit.available,
                display: 'flex',
                flexDirection: 'column',
                /* Відступи рахуємо від блоків: вони посередині, Бюрошка може зайти вгору до лого. */
                justifyContent: 'flex-start',
                paddingTop: fitTop,
              }
            : undefined
        }
      >
        <div
          ref={innerRef}
          style={
            fit.scale < 1
              ? {
                  transform: `scale(${fit.scale})`,
                  transformOrigin: 'top center',
                  /** Зменшений блок і далі займає свою природну висоту: прибираємо її залишок. */
                  marginBottom: fit.height - fit.natural,
                }
              : undefined
          }
        >
          <Container
            className={`grid gap-10 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:gap-14 ${
              /* З цінами блоки стоять в одну лінію знизу, лист очікування - посередині. */
              showForm ? 'lg:items-end' : 'lg:items-center'
            }`}
          >
            <div className="flex flex-col gap-5 lg:gap-4">
              <p className="text-xs font-bold tracking-[0.14em] text-[var(--color-accent-primary)] uppercase">
                {t('clubPage.kicker')}
              </p>
              <h1 className="font-[family-name:var(--font-heading)] text-[clamp(2rem,4.5vw,3.25rem)] leading-[1.05] font-bold tracking-[-0.04em] lg:text-[clamp(2rem,min(4.2vw,7.5vh),3.25rem)]">
                {t('clubPage.title')}
              </h1>
              <p className="max-w-[38rem] text-[1.1rem] leading-[1.55] text-white/80">
                {t('clubPage.lead')}
              </p>
              <ul className="flex flex-col gap-3">
                {ITEM_KEYS.map((key) => (
                  <li
                    key={key}
                    className="flex items-start gap-3 text-[1rem] leading-[1.45] text-white/90"
                  >
                    <Check
                      size={20}
                      strokeWidth={2.5}
                      className="mt-0.5 shrink-0 text-[var(--color-accent-primary)]"
                      aria-hidden
                    />
                    <span>{t(`clubPage.${key}`)}</span>
                  </li>
                ))}
                {showGift ? (
                  /* Купон-квиток: корінець з картинкою, перфорація, шкала місць */
                  <li className="relative mt-2 flex flex-col overflow-hidden rounded-[24px] border border-white/15 bg-[#151515] sm:flex-row">
                    <div className="relative aspect-[16/9] w-full shrink-0 sm:aspect-auto sm:min-h-[8.25rem] sm:w-[11rem]">
                      <img
                        src="/images/club/app/tile-lesson.webp"
                        alt=""
                        width={640}
                        height={480}
                        className={`absolute inset-0 h-full w-full object-cover object-[50%_40%] ${giftGone ? 'opacity-50 grayscale' : ''}`}
                      />
                      {giftGone ? (
                        <span className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 -rotate-12 rounded-lg border-[3px] border-[var(--color-accent-primary)] bg-[var(--color-cod-gray-base)]/70 px-3 py-1 font-[family-name:var(--font-heading)] text-lg font-extrabold tracking-wider text-[var(--color-accent-primary)] uppercase">
                          {t('clubPage.giftGoneStamp')}
                        </span>
                      ) : null}
                    </div>
                    <div
                      className="relative border-t-2 border-dashed border-white/20 sm:border-t-0 sm:border-l-2"
                      aria-hidden
                    >
                      <span className="absolute -top-[13px] -left-3 h-6 w-6 rounded-full bg-[var(--color-cod-gray-base)] sm:-top-3 sm:-left-[13px]" />
                      <span className="absolute -top-[13px] -right-3 h-6 w-6 rounded-full bg-[var(--color-cod-gray-base)] sm:top-auto sm:right-auto sm:-bottom-3 sm:-left-[13px]" />
                    </div>
                    <div className="flex min-w-0 flex-1 flex-col justify-center gap-3 px-5 py-4">
                      <span className="font-[family-name:var(--font-heading)] text-[1.05rem] leading-snug font-semibold text-white">
                        {t(giftGone ? 'clubPage.giftGoneHeadline' : 'clubPage.giftHeadline')}
                      </span>
                      <span className="flex flex-col gap-1.5">
                        <span className="flex gap-[3px]" aria-hidden>
                          {Array.from({ length: FOUNDER_GIFT_TOTAL }, (_, i) => (
                            <span
                              key={i}
                              className={`h-1.5 flex-1 rounded-full ${
                                i < FOUNDER_GIFT_TOTAL - giftLeft
                                  ? 'bg-white/15'
                                  : 'bg-[var(--color-accent-primary)]'
                              }`}
                            />
                          ))}
                        </span>
                        <span className="text-sm text-white/60">
                          {giftGone
                            ? t('clubPage.giftGoneSub')
                            : t('clubPage.giftLeft', { count: giftLeft })}
                        </span>
                      </span>
                    </div>
                  </li>
                ) : null}
              </ul>
              <p className="max-w-[38rem] text-[0.95rem] leading-[1.5] text-white/65">
                {t('clubPage.forWhom')} {t('clubPage.how')}
              </p>
            </div>

            <div className="relative mt-36 flex flex-col gap-5 rounded-[28px] border border-white/15 bg-[#151515] p-6 sm:mt-40 sm:p-8 lg:mt-0 lg:p-7">
              {/* Бюрошка вилазить з-за картки й спирається лапами на її край */}
              <div
                className="pointer-events-none absolute right-4 bottom-full flex items-end gap-2 sm:right-8"
                aria-hidden
              >
                <div className="club-bubble mb-14 rounded-2xl rounded-br-sm bg-[#fffcfa] px-3.5 py-2 text-[var(--color-cod-gray-base)] shadow-lg">
                  <p className="text-sm leading-tight font-bold sm:text-base">
                    {t('clubPage.mascotDe')}
                  </p>
                  <p className="text-xs leading-tight text-black/55 sm:text-sm">
                    {t('clubPage.mascotUk')}
                  </p>
                </div>
                <div className="h-[8.5rem] w-[8.6rem] overflow-hidden sm:h-[9.5rem] sm:w-[9.6rem]">
                  <img
                    src="/images/club/buroschka-lean.webp"
                    alt=""
                    width={480}
                    height={474}
                    className="club-peek h-full w-full object-contain object-bottom"
                  />
                </div>
              </div>
              {!offer && !offerFailed ? (
                <p className="text-white/70">{t('clubPage.loading')}</p>
              ) : null}

              {offerFailed ? <p className="text-white/80">{t('clubPage.offerError')}</p> : null}

              {offer && !offer.sales_open && !showForm ? (
                <>
                  {closed ? (
                    <>
                      <p className="text-lg font-semibold">{t('clubPage.closedTitle')}</p>
                      <p className="text-white/80">{t('clubPage.closedText')}</p>
                    </>
                  ) : (
                    <>
                      <p className="text-lg font-semibold">
                        {offer.sales_open_at
                          ? t('clubPage.opensOn', {
                              date: formatBerlinDate(offer.sales_open_at, locale),
                            })
                          : t('clubPage.opensSoon')}
                      </p>
                      <p className="text-white/80">
                        {t('clubPage.founderPreview', {
                          quarter: formatEur(priceOf('quarter'), locale),
                          month: formatEur(priceOf('month'), locale),
                        })}
                      </p>
                    </>
                  )}
                  <WaitlistDialog
                    topic="club"
                    source="club-page"
                    label={t('landing.clubNotify')}
                    buttonClassName="inline-flex w-full items-center justify-center rounded-full bg-[var(--color-accent-primary)] px-6 py-3 text-base font-semibold text-[var(--color-cod-gray-base)] transition-colors hover:brightness-110"
                    title={t('waitlist.clubTitle')}
                  />
                  {CLUB_TELEGRAM_URL ? (
                    <a
                      href={CLUB_TELEGRAM_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center gap-2 rounded-full border border-white/40 px-6 py-3 text-base font-semibold text-white transition-colors hover:bg-white/10"
                    >
                      <Icon name={ICON_NAMES.TELEGRAM} size={20} className="shrink-0" />
                      {t('landing.clubTelegram')}
                    </a>
                  ) : null}
                  {closed ? (
                    <button
                      type="button"
                      onClick={() => setRenewing(true)}
                      className="text-sm text-white/70 underline underline-offset-4 hover:text-white"
                    >
                      {t('clubPage.renewToggle')}
                    </button>
                  ) : null}
                </>
              ) : null}

              {offer && showForm ? (
                <form className="flex flex-col gap-3" onSubmit={pay}>
                  {closed ? (
                    <p className="text-sm text-white/75">{t('clubPage.renewNote')}</p>
                  ) : null}
                  {!closed && offer.founder ? (
                    <p className="text-sm leading-snug text-white/60">
                      {t('clubPage.founderUntil', {
                        date: formatBerlinDate(offer.founder_deadline, locale),
                      })}
                    </p>
                  ) : null}

                  {plans.map((key) => (
                    <label
                      key={key}
                      className={`flex cursor-pointer items-start gap-3 rounded-2xl border px-4 py-3 transition-colors ${
                        plan === key
                          ? 'border-[var(--color-accent-primary)] bg-white/[0.08]'
                          : 'border-white/20'
                      }`}
                    >
                      <input
                        type="radio"
                        name="plan"
                        value={key}
                        checked={plan === key}
                        onChange={() => setPlan(key)}
                        className="mt-2 accent-[var(--color-accent-primary)]"
                      />
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="flex items-baseline justify-between gap-3">
                          <span className="font-semibold">{t(`clubPage.plan_${key}`)}</span>
                          <span className="flex items-baseline gap-2 whitespace-nowrap">
                            {offer.founder && typeof offer.regular_prices[key] === 'number' ? (
                              <s className="text-sm text-white/45">
                                {formatEur(offer.regular_prices[key], locale)}
                              </s>
                            ) : null}
                            <span className="font-[family-name:var(--font-heading)] text-2xl font-bold">
                              {formatEur(priceOf(key), locale)}
                            </span>
                          </span>
                        </span>
                        {key === 'quarter' ? (
                          <span className="text-sm text-white/60">{t('clubPage.quarterHint')}</span>
                        ) : null}
                        {key === 'half' ? (
                          <span className="text-sm text-white/60">{t('clubPage.halfHint')}</span>
                        ) : null}
                      </span>
                    </label>
                  ))}

                  <label className="mt-1 flex flex-col text-sm">
                    <span className="sr-only">{t('clubPage.emailLabel')}</span>
                    <input
                      type="email"
                      required
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder={t('clubPage.emailLabel')}
                      className="rounded-full border border-white/25 bg-white/[0.06] px-5 py-3 text-base text-white placeholder:text-white/40 focus:border-[var(--color-accent-primary)] focus:outline-none"
                    />
                  </label>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="inline-flex w-full items-center justify-center rounded-full bg-[var(--color-accent-primary)] px-6 py-3 text-base font-semibold text-[var(--color-cod-gray-base)] transition-colors hover:brightness-110 disabled:opacity-60"
                  >
                    {submitting
                      ? t('clubPage.redirecting')
                      : closed
                        ? t('clubPage.renew')
                        : t('clubPage.pay', { price: formatEur(priceOf(plan), locale) })}
                  </button>

                  {error ? <p className="text-sm text-red-300">{error}</p> : null}

                  <p className="text-xs leading-relaxed text-white/55">
                    {t('clubPage.legalPrefix')}{' '}
                    <Link to={ROUTES.OFFER} className="underline">
                      {t('clubPage.legalOffer')}
                    </Link>
                    . {t('clubPage.noAutoRenew')}
                  </p>
                </form>
              ) : null}
            </div>
          </Container>
        </div>
      </div>
    </Section>
  );
};

export default ClubPage;
