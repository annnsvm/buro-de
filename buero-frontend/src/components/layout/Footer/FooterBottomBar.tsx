import React from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ROUTES } from '@/helpers/routes';
import { forgetConsent } from '@/analytics';
import Container from '../Container/Container';

const linkClass =
  'text-[0.8125rem] text-[var(--color-neutral-light)] underline transition-colors hover:text-[var(--color-neutral-white)]';

/** compact: тонкий рядок для сторінки клубу, яка вміщається в один екран. */
const FooterBottomBar: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { t } = useTranslation();
  const currentYear = new Date().getFullYear();

  return (
    <div className="border-t border-[var(--opacity-neutral-darkest-15)]">
      <Container
        className={`flex flex-col items-center justify-between sm:flex-row ${compact ? 'gap-2 py-3 lg:gap-4 lg:py-2.5' : 'gap-3 py-4'}`}
      >
        <p
          className={`order-2 text-[0.75rem] text-[var(--color-neutral-base)] sm:order-1 ${compact ? 'lg:shrink-0 lg:whitespace-nowrap' : ''}`}
        >
          {t('footer.copyright', { year: currentYear })}
        </p>
        <nav aria-label={t('footer.legalNav')} className={`order-1 flex flex-wrap items-center justify-center sm:order-2 ${compact ? 'gap-x-4 gap-y-2 lg:justify-end lg:gap-x-3' : 'gap-4'}`}>
          <Link to={ROUTES.PRIVACY} className={linkClass}>
            {t('footer.privacyPolicy')}
          </Link>
          <Link to={ROUTES.TERMS} className={linkClass}>
            {t('footer.terms')}
          </Link>
          <Link to={ROUTES.COOKIES} className={linkClass}>
            {t('footer.cookies')}
          </Link>
          <Link to={ROUTES.PAYMENT} className={linkClass}>
            {t('footer.payment')}
          </Link>
          <Link to={ROUTES.OFFER} className={linkClass}>
            {t('footer.offer')}
          </Link>
          {/*
            Changing your mind, which the Cookie Policy promises in so many words: the
            visitor "may refuse optional cookies" and may do it at any time. Forgetting the
            answer brings the banner back, so the choice is made in the same place it was
            made the first time rather than in a second screen that says the same thing.
          */}
          <button type="button" onClick={forgetConsent} className={linkClass}>
            {t('cookies.manage')}
          </button>
        </nav>
      </Container>
    </div>
  );
};

export default FooterBottomBar;
