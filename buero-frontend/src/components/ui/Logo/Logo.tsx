import { LogoProps } from '@/types/components/ui/Logo.types';

const LOGO_LIGHT = '/images/logo_light.webp';
const LOGO_DARK= '/images/logo_dark.webp';

/**
 * Справжні пропорції файлу: 480x183.
 *
 * Ширину рахуємо з висоти, а не навпаки. Усі місця, де лого ставиться, писалися під
 * старий файл, у якого всередині був порожній кант, тож він був ширшим і нижчим
 * (1.95:1 проти 2.63:1). Якби ми слухалися заданої ширини, лого стало б на кілька
 * пікселів нижчим за те, що було, - саме це й помітно в шапці.
 */
const LOGO_RATIO = 480 / 183;

const Logo = ({
  width: _width = 70,
  height = 28,
  alt = 'buero.de',
  className = '',
  isLight = false,
  ...rest
}: LogoProps) => {
  return (
    <img
      src={isLight ? LOGO_LIGHT : LOGO_DARK}
      alt={alt}
      width={Math.round(height * LOGO_RATIO)}
      height={height}
      className={className}
      loading="eager"
      decoding="async"
      {...rest}
    />
  );
};

export default Logo;
