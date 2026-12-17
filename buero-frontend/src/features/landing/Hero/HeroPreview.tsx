import type { FC, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/ui';
import { ICON_NAMES } from '@/helpers/iconNames';
import { ROUTES } from '@/helpers/routes';

/**
 * Одна форма картки на обидві.
 *
 * Картки малювали руками поруч, і вони розійшлися: в однієї риска під написом була вдвічі
 * тонша й коротша, в другої - ні, а зверху ще й лежав білий роздільник на всю ширину,
 * якого в сусідки не було. Поки форма одна, розійтися вони більше не можуть.
 */
const CARD =
  'group @container block w-full rounded-[28px] border border-white/25 bg-white/12 p-5 text-white backdrop-blur-md transition-transform duration-200 hover:scale-[1.03] focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none sm:w-[78%] sm:p-6';

type CardBodyProps = {
  /** Ліва частина напису зверху: назва, виділена кольором. */
  name: ReactNode;
  /** Права частина: коли відкриття або скільки уроків. */
  meta: string;
  title: string;
  /** Рядок, який пояснює, що це взагалі таке. Без нього «Klub» нічого не означає. */
  explains: string;
};

const CardBody: FC<CardBodyProps> = ({ name, meta, title, explains }) => {
  const { t } = useTranslation();

  return (
    <>
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-bold tracking-[0.12em] uppercase">
        {name}
        <span className="text-white/50">{meta}</span>
      </p>
      <div className="mt-3 h-1 w-20 rounded-full bg-[var(--color-accent-primary)]/80" />
      <p className="mt-4 max-w-full font-[family-name:var(--font-heading)] text-[clamp(1.75rem,13cqi,3.5rem)] leading-none font-bold tracking-[-0.05em]">
        {title}
      </p>
      <p className="mt-3 text-[0.8rem] leading-[1.4] text-white/75">{explains}</p>
      <p className="mt-4 inline-flex items-center gap-2 text-[11px] font-bold tracking-[0.12em] text-white/60 uppercase transition-colors group-hover:text-white">
        {t('landing.heroCardOpen')}
        <Icon name={ICON_NAMES.ARROW_RIGHT} size={12} strokeWidth={3} className="shrink-0" />
      </p>
    </>
  );
};

/**
 * Дві картки на фото в шапці: клуб і курси.
 *
 * Раніше це була картинка, яку не можна натиснути, і людина, якій саме вона й упала в око,
 * мусила шукати те саме десь нижче. Тепер кожна веде туди, про що вона: клуб - до блоку
 * клубу на цій же сторінці, курси - у каталог.
 */
const HeroPreview: FC = () => {
  const { t } = useTranslation();

  /** Якір на цій же сторінці: гортаємо самі, бо стрибок через усю сторінку збиває з ніг. */
  const toClub = (event: React.MouseEvent<HTMLAnchorElement>) => {
    const club = document.getElementById('club');
    if (!club) return;
    event.preventDefault();
    club.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  /**
   * На телефоні картки стоять стовпчиком, рівні й на всю ширину.
   *
   * Нахил і накладання - прикраса для широкого екрана. На 440 px дві нахилені картки
   * налазять одна на одну, і пояснення про клуб ховається під сусідкою саме в того, хто
   * читає з телефона, а таких тут більшість.
   *
   * Відступ знизу теж лише на телефоні: там нижня картка - остання річ у шапці, і без
   * нього вона впирається просто в білий блок, що йде далі. На широкому екрані картки
   * лежать у своїй коробці висотою 420 px, і відступ там нічого не тримає.
   */
  return (
    <div className="flex w-full flex-col gap-4 pb-12 sm:relative sm:mx-auto sm:block sm:h-[420px] sm:max-w-[460px] sm:pb-0 lg:mx-0 lg:max-w-none">
      <a
        href="#club"
        onClick={toClub}
        className={`${CARD} sm:absolute sm:top-0 sm:right-0 sm:rotate-[8deg]`}
      >
        <CardBody
          name={
            <span className="inline-flex items-center gap-1.5 text-white/85">
              <Icon
                name={ICON_NAMES.TELEGRAM}
                size={14}
                className="shrink-0 text-[var(--color-accent-primary)]"
              />
              {t('landing.heroCardIntegrationName')}
            </span>
          }
          meta={t('landing.heroCardIntegrationLevel')}
          title="Klub"
          explains={t('landing.heroCardIntegrationExplains')}
        />
      </a>

      <Link
        to={ROUTES.COURSES}
        className={`${CARD} sm:absolute sm:bottom-0 sm:left-0 sm:-rotate-[7deg]`}
      >
        <CardBody
          name={
            <span className="text-[var(--color-accent-primary)]">
              {t('landing.heroCardLanguageName')}
            </span>
          }
          meta={t('landing.heroCardLanguageLessons')}
          title="A1-A2"
          explains={t('landing.heroCardLanguageExplains')}
        />
      </Link>
    </div>
  );
};

export default HeroPreview;
