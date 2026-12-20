import { Link, useLocation } from 'react-router-dom';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ROUTES, isHeaderLightByPath } from '../../../helpers/routes';
import { Logo } from '@/components/ui';
import Container from '../Container/Container';
import HeaderNavBar from '@/components/layout/Header/HeaderNavBar';
import HeaderAuthBar from './HeaderAuthBar';
import HeaderMobileMenu from './HeaderMobileMenu';
import LanguageSwitcher from './LanguageSwitcher';

type HeaderProps = {
  /** Лише логотип, без меню й входу: для сторінки оплати клубу. */
  minimal?: boolean;
};

const Header = ({ minimal = false }: HeaderProps) => {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const [isOpen, setIsOpen] = useState(false);
  const isLight = isHeaderLightByPath(pathname);

  return (
    <header
      className={'absolute top-0 right-0 left-0 z-50 transition-colors duration-200 bg-transparent'}
    >
      <Container>
        <div className={`flex items-center justify-between gap-6 text-lg ${minimal ? 'py-6 lg:py-8' : 'py-12'}`}>
          <div className="flex items-center gap-8 lg:gap-10">
            <Link
              to={ROUTES.HOME}
              className="flex items-center gap-2 transition-opacity hover:opacity-80"
              aria-label={t('header.goHome')}
            >
              <Logo width={minimal ? 64 : 88} height={minimal ? 25 : 35} isLight = {isLight} className={minimal ? 'h-[25px] w-auto lg:h-[38px]' : ''}/>
            </Link>
            {!minimal && (
              <HeaderNavBar
                pathname={pathname}
                isLight={isLight}
                className="hidden lg:flex"
              />
            )}
          </div>
          {!minimal && (
            <>
              <div className="hidden items-center gap-2 lg:flex">
                <LanguageSwitcher isLight={isLight} />
                <HeaderAuthBar isLight={isLight} />
              </div>
              <HeaderMobileMenu
                isOpen={isOpen}
                setIsOpen={setIsOpen}
                isLight={isLight}
                pathname={pathname}
                className="flex lg:hidden"
              />
            </>
          )}
        </div>
      </Container>
    </header>
  );
};

export default Header;
