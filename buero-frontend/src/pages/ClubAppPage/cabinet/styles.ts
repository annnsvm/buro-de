/** Спільні шматки кабінету: картка, заголовок розділу, шкала. Стиль як у першій версії. */
export const CARD =
  'rounded-3xl border border-black/10 bg-white p-4 shadow-[0_14px_30px_-24px_rgba(10,10,10,0.5)]';
export const DARK_CARD =
  'rounded-3xl border border-white/10 bg-[#151515] p-5 text-white shadow-[0_18px_40px_-20px_rgba(10,10,10,0.6)]';
export const BUTTON =
  'inline-flex w-full items-center justify-center gap-2 rounded-full bg-[var(--color-accent-primary)] px-5 py-3 text-base font-semibold text-[var(--color-cod-gray-base)] disabled:opacity-50';
export const GHOST_BUTTON =
  'inline-flex w-full items-center justify-center gap-2 rounded-full border border-black/20 bg-white px-5 py-3 text-base font-semibold disabled:opacity-50';
export const KICKER =
  'text-xs font-bold tracking-[0.14em] text-[var(--color-accent-primary)] uppercase';

export const formatBerlin = (iso: string, locale: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(locale.startsWith('uk') ? 'uk-UA' : 'en-GB', {
    timeZone: 'Europe/Berlin',
    ...options,
  }).format(new Date(iso));
