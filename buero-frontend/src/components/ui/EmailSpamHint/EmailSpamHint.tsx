import React from 'react';
import { useTranslation } from 'react-i18next';
import { ShieldAlert, Tag } from 'lucide-react';

type EmailSpamHintProps = {
  className?: string;
  tone?: 'dark' | 'light';
};

/**
 * Підказка «не бачиш листа - глянь у Спам і Промоакції».
 *
 * Gmail часто кладе перший лист від нового відправника в «Промоакції» або «Спам», і людина
 * думає, що нічого не прийшло. Бюрошка з знаком питання і дві «папки», схожі на вкладки
 * пошти: одразу видно, куди дивитись. Не сперечається з головною кнопкою.
 */
const EmailSpamHint: React.FC<EmailSpamHintProps> = ({ className = '', tone = 'dark' }) => {
  const { t } = useTranslation();
  const isDark = tone === 'dark';
  const folders = [
    { key: 'spam', Icon: ShieldAlert },
    { key: 'promo', Icon: Tag },
  ] as const;

  return (
    <div
      role="note"
      className={`relative flex items-center gap-3 rounded-2xl border py-2.5 pr-3 pl-2 text-left ${
        isDark ? 'border-white/10 bg-white/[0.05]' : 'border-[#efe2da] bg-white'
      } ${className}`}
    >
      <img
        src="/images/club/buroschka-hm.webp"
        alt=""
        width={160}
        height={160}
        loading="lazy"
        className="-my-1 h-16 w-16 shrink-0 -rotate-6 object-contain drop-shadow-[0_6px_10px_rgba(0,0,0,0.18)]"
      />
      <div className="min-w-0">
        <p
          className={`font-[family-name:var(--font-heading)] text-[0.95rem] leading-tight font-bold ${
            isDark ? 'text-white' : 'text-[var(--color-cod-gray-base)]'
          }`}
        >
          {t('emailSpamHint.title')}
        </p>
        <p className={`mt-0.5 text-xs leading-snug ${isDark ? 'text-white/60' : 'text-black/55'}`}>
          {t('emailSpamHint.text')}
        </p>
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {folders.map(({ key, Icon }) => (
            <span
              key={key}
              className="inline-flex items-center gap-1 rounded-full bg-[var(--color-accent-primary)]/15 px-2.5 py-1 text-xs font-semibold text-[var(--color-accent-primary)]"
            >
              <Icon size={13} strokeWidth={2.5} aria-hidden />
              {t(`emailSpamHint.${key}`)}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
};

export default EmailSpamHint;
