import React from 'react';
import { useTranslation } from 'react-i18next';
import { MailWarning } from 'lucide-react';

type EmailSpamHintProps = {
  className?: string;
  tone?: 'dark' | 'light';
};

/**
 * Підказка «не бачиш листа - глянь у Спам і Промоакції».
 *
 * Gmail часто кладе перший лист від нового відправника в «Промоакції» або «Спам», і людина
 * думає, що нічого не прийшло. Компактна: помітна завдяки іконці й жирному початку, але не
 * забирає увагу від головної кнопки.
 */
const EmailSpamHint: React.FC<EmailSpamHintProps> = ({ className = '', tone = 'dark' }) => {
  const { t } = useTranslation();
  const isDark = tone === 'dark';
  return (
    <p
      role="note"
      className={`flex items-start gap-2 rounded-xl px-3 py-2 text-left text-xs leading-snug ${
        isDark ? 'bg-white/[0.07] text-white/75' : 'bg-[#f5ede8] text-black/65'
      } ${className}`}
    >
      <MailWarning
        size={16}
        strokeWidth={2.25}
        className="mt-px shrink-0 text-[var(--color-accent-primary)]"
        aria-hidden
      />
      <span>
        <strong className={isDark ? 'text-white' : 'text-black/85'}>
          {t('emailSpamHint.title')}
        </strong>{' '}
        {t('emailSpamHint.text')}
      </span>
    </p>
  );
};

export default EmailSpamHint;
