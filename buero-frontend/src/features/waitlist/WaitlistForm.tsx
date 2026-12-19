import { useId, useState, type FC, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { apiInstance } from '@/api/apiInstance';
import { API_ENDPOINTS } from '@/api/apiEndpoints';
import { Check } from 'lucide-react';
import { EmailSpamHint } from '@/components/ui';
import { LEAD_MAGNET_FILENAME, LEAD_MAGNET_URL } from '@/helpers/leadMagnet';

export type WaitlistFormProps = {
  topic: 'course' | 'club';
  courseId?: string;
  /** Звідки прийшли: щоб потім бачити, яке місце на сайті збирає людей. */
  source: string;
  /** "dark" - для темних блоків, де поле має бути світлим на прозорому тлі. */
  tone?: 'light' | 'dark';
  /**
   * Чи писати тут про подарунок. Вікно листа очікування малює його власною шапкою, і
   * другий опис того самого поруч - це рівно той суцільний текст, який ніхто не читає.
   */
  gift?: boolean;
  className?: string;
};

type Status = 'idle' | 'sending' | 'done' | 'error';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * «Повідомити, коли вийде»: одне поле пошти і кнопка.
 *
 * Без імені й без телефону свідомо. Людина, яка чекає курс, ще нічого не купує, і кожне
 * зайве поле тут коштує записів. Пароль теж не потрібен: акаунт вона створить, коли
 * буде що відкривати.
 *
 * Кліки всередині не повинні відкривати картку курсу, тому всі події зупиняються тут.
 */
const WaitlistForm: FC<WaitlistFormProps> = ({
  topic,
  courseId,
  source,
  tone = 'light',
  gift = true,
  className = '',
}) => {
  const { t, i18n } = useTranslation();
  const inputId = useId();
  const [email, setEmail] = useState('');
  const [status, setStatus] = useState<Status>('idle');
  const [invalid, setInvalid] = useState(false);

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    event.stopPropagation();
    const value = email.trim();
    if (!EMAIL_PATTERN.test(value)) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    setStatus('sending');
    try {
      await apiInstance.post(API_ENDPOINTS.waitlist.join, {
        email: value,
        topic,
        ...(courseId ? { courseId } : {}),
        locale: i18n.language?.startsWith('uk') ? 'uk' : 'en',
        source,
      });
      setStatus('done');
    } catch {
      setStatus('error');
    }
  };

  const isDark = tone === 'dark';

  if (status === 'done') {
    return (
      <div role="status" className={`flex w-full flex-col gap-3 ${className}`}>
        <div
          className={`flex items-start gap-3 rounded-2xl p-4 ${
            isDark ? 'bg-white/10' : 'bg-[var(--color-surface-background)]'
          }`}
        >
          <span
            aria-hidden
            className="mt-0.5 inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-[var(--color-accent-primary)] text-white"
          >
            <Check size={16} strokeWidth={3} />
          </span>
          <p
            className={`text-sm leading-[1.4] font-semibold ${isDark ? 'text-white' : 'text-[var(--color-text-primary)]'}`}
          >
            {t('waitlist.done')}
          </p>
        </div>
        {LEAD_MAGNET_URL ? (
          <>
            <a
              href={LEAD_MAGNET_URL}
              download={LEAD_MAGNET_FILENAME}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex w-full items-center justify-center rounded-full bg-[var(--color-primary)] px-6 py-3 text-base font-semibold text-[var(--color-text-on-accent)] transition-colors hover:bg-[var(--color-primary-hover)]"
            >
              {t('waitlist.giftDownload')}
            </a>
            <p
              className={`text-xs ${isDark ? 'text-white/70' : 'text-[var(--color-text-secondary)]'}`}
            >
              {t('waitlist.giftSaved')}
            </p>
          </>
        ) : null}
        <EmailSpamHint tone={tone} />
      </div>
    );
  }

  return (
    <form
      noValidate
      onSubmit={onSubmit}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
      className={`flex w-full flex-col gap-2 ${className}`}
    >
      {gift && LEAD_MAGNET_URL ? (
        <p
          className={`text-sm leading-[1.45] ${isDark ? 'text-white/80' : 'text-[var(--color-text-secondary)]'}`}
        >
          {t('waitlist.giftPromise')}
        </p>
      ) : null}
      <label htmlFor={inputId} className="sr-only">
        {t('waitlist.emailLabel')}
      </label>
      <div className="flex w-full flex-col gap-2 sm:flex-row">
        <input
          id={inputId}
          type="email"
          inputMode="email"
          autoComplete="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder={t('waitlist.emailPlaceholder')}
          aria-invalid={invalid}
          className={`min-w-0 flex-1 rounded-full border px-5 py-3 text-base outline-none transition-colors focus:border-[var(--color-primary)] ${
            isDark
              ? 'border-white/30 bg-white/10 text-white placeholder:text-white/60'
              : 'border-[var(--opacity-neutral-darkest-15)] bg-[var(--color-neutral-white)] text-[var(--color-text-primary)]'
          }`}
        />
        <button
          type="submit"
          disabled={status === 'sending'}
          className="inline-flex shrink-0 items-center justify-center rounded-full bg-[var(--color-primary)] px-6 py-3 text-base font-semibold text-[var(--color-text-on-accent)] transition-colors hover:bg-[var(--color-primary-hover)] disabled:opacity-60"
        >
          {status === 'sending' ? t('waitlist.sending') : t('waitlist.submit')}
        </button>
      </div>
      {invalid ? (
        <p className={`text-xs ${isDark ? 'text-white' : 'text-[var(--color-text-secondary)]'}`}>
          {t('auth.validation.emailInvalid')}
        </p>
      ) : null}
      {status === 'error' ? (
        <p className={`text-xs ${isDark ? 'text-white' : 'text-[var(--color-text-secondary)]'}`}>
          {t('waitlist.error')}
        </p>
      ) : (
        <p className={`text-xs ${isDark ? 'text-white/70' : 'text-[var(--color-text-secondary)]'}`}>
          {t('waitlist.note')}
        </p>
      )}
    </form>
  );
};

export default WaitlistForm;
