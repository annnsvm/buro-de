import { ReactNode } from 'react';

type BaseDialogProps = {
  isOpen: boolean;
  handleOpenChange: (isOpen: boolean) => void;
  titleId?: string;
  descriptionId?: string;
  openCloseAnimation?: boolean;
  onExitAnimationComplete?: () => void;
  contentClassName?: string;
  /** Тло під вікном. Задається лише там, де вікно має бути помітнішим за сторінку. */
  overlayClassName?: string;
  closeButtonClassName?: string;
  closeIconColor?: string;
  children: ReactNode;
};

export type { BaseDialogProps };
