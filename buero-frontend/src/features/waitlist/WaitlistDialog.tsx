import { useState, type FC, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Check } from 'lucide-react';
import { BaseDialog } from '@/components/modal';
import { LEAD_MAGNET_URL } from '@/helpers/leadMagnet';
import WaitlistForm, { type WaitlistFormProps } from './WaitlistForm';

export type WaitlistDialogProps = Pick<
  WaitlistFormProps,
  'topic' | 'courseId' | 'source'
> & {
  /** Напис на кнопці, яка відкриває вікно. */
  label: ReactNode;
  /** Класи кнопки: на картці курсу вона головна, у блоці клубу - світла на темному. */
  buttonClassName: string;
  /** На що саме людина підписується. Для курсу і для клубу він різний. */
  title: string;
};

/** Розділи подарунка. Плашками, бо речення довжиною в абзац ніхто не читає. */
const GIFT_TOPICS = ['amt', 'doctor', 'work', 'home'] as const;

/**
 * Лист очікування у вікні, а не рядком під кнопкою.
 *
 * Поле пошти, яке розкривається просто в картці, доводиться втискати між ціною і
 * кнопками, і обіцянку подарунка туди вже не вмістити - а саме вона й робить з
 * «лишу пошту колись» дію просто зараз.
 *
 * Темна шапка існує, щоб подарунок було видно, не читаючи. Спершу це був абзац тексту
 * над полем, і він програвав рівно тому, через що взагалі існує: суцільний текст у
 * вікні, яке відкрилося саме, прогортають очима й закривають.
 */
const WaitlistDialog: FC<WaitlistDialogProps> = ({
  topic,
  courseId,
  source,
  label,
  buttonClassName,
  title,
}) => {
  const { t } = useTranslation();
  const [isOpen, setIsOpen] = useState(false);
  const hasGift = Boolean(LEAD_MAGNET_URL);

  return (
    <>
      <button
        type="button"
        onClick={(event) => {
          /** Кліки всередині картки курсу не повинні відкривати саму картку. */
          event.stopPropagation();
          setIsOpen(true);
        }}
        className={buttonClassName}
      >
        {label}
      </button>

      <BaseDialog
        isOpen={isOpen}
        handleOpenChange={setIsOpen}
        openCloseAnimation
        overlayClassName="bg-black/75 backdrop-blur-[3px]"
        contentClassName="buero-dialog-panel-max relative z-[1] flex w-[calc(100%-2rem)] max-w-[420px] flex-col overflow-hidden rounded-[28px] bg-[var(--color-neutral-white)] p-0 focus:outline-none [&>button]:top-3 [&>button]:right-3 [&>button]:h-9 [&>button]:w-9"
        closeIconColor={hasGift ? '#ffffff' : undefined}
        closeButtonClassName={
          hasGift ? 'text-white hover:bg-white/15' : undefined
        }
      >
        {hasGift ? (
          <div className="bg-[var(--color-cod-gray-base)] px-6 pt-6 pb-7 text-white sm:px-7">
            <p className="inline-flex rounded-full bg-[var(--color-accent-primary)] px-3 py-1 text-[10px] font-bold tracking-[0.14em] text-[var(--color-cod-gray-base)] uppercase">
              {t('waitlist.giftBadge')}
            </p>
            <p className="mt-4 pr-8 font-[family-name:var(--font-heading)] text-[1.7rem] leading-[1.05] font-bold tracking-[-0.04em]">
              {t('waitlist.giftTitle')}
            </p>
            <p className="mt-2 text-sm text-white/65">{t('waitlist.giftMeta')}</p>
          </div>
        ) : null}

        <div className="flex flex-col gap-4 px-6 pt-5 pb-6 sm:px-7 sm:pb-7">
          {hasGift ? (
            <ul className="flex flex-wrap gap-1.5">
              {GIFT_TOPICS.map((key) => (
                <li
                  key={key}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[var(--color-surface-background)] px-3 py-1.5 text-[0.8rem] font-medium text-[var(--color-text-primary)]"
                >
                  <Check
                    size={13}
                    strokeWidth={3}
                    aria-hidden
                    className="shrink-0 text-[var(--color-accent-primary)]"
                  />
                  {t(`waitlist.topics.${key}`)}
                </li>
              ))}
            </ul>
          ) : null}

          <p className="text-base leading-[1.35] font-semibold text-[var(--color-text-primary)]">
            {title}
          </p>

          <WaitlistForm topic={topic} courseId={courseId} source={source} gift={false} />
        </div>
      </BaseDialog>
    </>
  );
};

export default WaitlistDialog;
