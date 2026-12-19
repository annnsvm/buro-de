import React from 'react';
import { useTranslation } from 'react-i18next';
import { MailWarning } from 'lucide-react';

type EmailSpamHintProps = {
  className?: string;
};

/**
 * Помітна плашка «не бачиш листа - глянь у Спам і Промоакції».
 *
 * Gmail часто кладе перший лист від нового відправника в «Промоакції» або «Спам», і людина
 * думає, що нічого не прийшло. Плашка яскрава навмисно: дрібний сірий рядок ніхто не читає.
 * Однакова на темному й світлому тлі, бо має власний фон.
 */
const EmailSpamHint: React.FC<EmailSpamHintProps> = ({ className = '' }) => {
  const { t } = useTranslation();
  return (
    <div
      role="note"
      className={`flex items-start gap-3 rounded-2xl border-2 border-[#f2b705] bg-[#fff4c2] p-4 text-left text-[#3d2f00] ${className}`}
    >
      <MailWarning size={26} strokeWidth={2.25} className="mt-0.5 shrink-0 text-[#c98f00]" aria-hidden />
      <div className="flex flex-col gap-1">
        <p className="text-base leading-snug font-bold">{t('emailSpamHint.title')}</p>
        <p className="text-sm leading-snug">{t('emailSpamHint.text')}</p>
      </div>
    </div>
  );
};

export default EmailSpamHint;
