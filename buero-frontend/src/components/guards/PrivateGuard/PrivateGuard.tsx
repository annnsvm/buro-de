import { useEffect } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { ROUTES } from '@/helpers/routes';
import { useAppDispatch, useAppSelector } from '@/redux/hooks';
import { selectIsAuthenticated } from '@/redux/slices/auth';
import { openGlobalModal } from '@/redux/slices/ui/uiSlice';
import { PrivateGuardProps } from '@/types/components/guards/Guards.types';

/**
 * A page only a signed-in student may see, and a way back to it.
 *
 * Sending someone to the home page is the easy half. The half that matters is that they
 * were going somewhere: every "your course is open" and "thank you for your payment"
 * letter carries a link to one specific course, and those links are opened from an
 * inbox, where the browser usually has no session. Drop the destination on the floor
 * and the student lands on the landing page, moments after paying, with nothing to
 * explain why. The address they wanted is the one thing we must not lose.
 *
 * So the intended path is handed to the sign-in dialog, which navigates to it once the
 * student is through. This replaces a `state={{ from }}` that the guard used to set and
 * that nothing in the app ever read.
 */
const PrivateGuard = ({ children }: PrivateGuardProps) => {
  const isAuthenticated = useAppSelector(selectIsAuthenticated);
  const location = useLocation();
  const dispatch = useAppDispatch();

  /** The query string belongs to the destination too, so it travels with the path. */
  const intended = `${location.pathname}${location.search}`;

  useEffect(() => {
    if (isAuthenticated) return;
    /**
     * Club members arrive from Telegram, most of them without an account yet, so a link
     * from the club opens sign-up first. The dialog still lets them switch to sign-in.
     */
    const fromClub = new URLSearchParams(location.search).get('from') === 'club';
    dispatch(openGlobalModal({ type: fromClub ? 'signup' : 'login', redirectTo: intended }));
  }, [dispatch, isAuthenticated, intended, location.search]);

  if (!isAuthenticated) {
    return <Navigate to={ROUTES.HOME} replace />;
  }

  return <>{children}</>;
};

export default PrivateGuard;
