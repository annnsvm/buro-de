import { Icon } from '@/components/ui/Icon';
import { ICON_NAMES } from '@/helpers/iconNames';
import LinkBtn from '@/components/ui/Link';
import { ROUTES } from '@/helpers/routes';
import React from 'react';
import { useTranslation } from 'react-i18next';

/**
 * Дві кнопки замість однієї «Почати».
 *
 * «Почати» не казало, що саме починається, і вело в каталог так само, як ще чотири кнопки
 * нижче. Тепер людина обирає сама: хто не знає свого рівня, йде до питання «З чого
 * почати?», хто вже знає - одразу до курсів і цін.
 */
const HeroActionBtn: React.FC = () => {
  const { t } = useTranslation();

  return (
    <div className="flex w-full flex-col items-center justify-center gap-3 sm:flex-row">
      <LinkBtn
        to={`${ROUTES.COURSES}#where-to-start`}
        variant="primary"
        className="flex min-w-[240px] items-center justify-center gap-3 px-10 py-3 text-base font-semibold"
      >
        <span>{t('landing.heroCtaLevel')}</span>
        <Icon
          name={ICON_NAMES.ARROW_RIGHT}
          color="var(--color-white)"
          size={15}
          strokeWidth={3}
          className="animate-bounce-x"
        />
      </LinkBtn>
      <LinkBtn
        to={ROUTES.COURSES}
        variant="outline"
        className="flex min-w-[240px] items-center justify-center px-10 py-3 text-base font-semibold"
      >
        <span>{t('landing.heroCtaCourses')}</span>
      </LinkBtn>
    </div>
  );
};

export default HeroActionBtn;
