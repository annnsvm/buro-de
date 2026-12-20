import { createBrowserRouter, Outlet } from 'react-router-dom';
import { lazy } from 'react';

import { ROUTES } from '../helpers/routes';
import CookieConsentBanner from '../analytics/CookieConsentBanner';
import MetaPixelPageViews from '../analytics/MetaPixelPageViews';
import { ModalProvider } from '../components/modal';
import SharedLayout from '../components/layout/SharedLayout/SharedLayout';
import PrivateGuard from '../components/guards/PrivateGuard/PrivateGuard';

const HomePage = lazy(() => import('../pages/HomePage/HomePage'));
const SuccessPurchase = lazy(() => import('../pages/SuccessPurchase/SuccessPurchase'));
const CancelPurchase = lazy(() => import('../pages/CancelPurchase/CancelPurchase'));
/**
 * These three were the only pages imported eagerly, which put the whole course player -
 * the YouTube helpers, the exercise renderers, the quiz panel - into the bundle that an
 * anonymous visitor downloads to read the landing page.
 */
const CoursesCatalogPage = lazy(() => import('../pages/CoursesCatalogPage/CoursesCatalogPage'));
const MyLearningPage = lazy(() => import('../pages/MyLearningPage/MyLearningPage'));
const CoursePage = lazy(() => import('../pages/CoursePage/CoursePage'));
const CourseManagmentPage = lazy(() => import('../pages/CourseManagmentPage/CourseManagmentPage'));
const TeacherStudentsPage = lazy(() => import('../pages/TeacherStudentsPage/TeacherStudentsPage'));
const VocabularyPage = lazy(() => import('../pages/VocabularyPage/VocabularyPage'));
const NotFoundPage = lazy(() => import('../pages/NotFoundPage/NotFoundPage'));
const PrivacyPolicyPage = lazy(() => import('../pages/PrivacyPolicyPage/PrivacyPolicyPage'));
const TermsOfServicePage = lazy(() => import('../pages/TermsOfServicePage/TermsOfServicePage'));
const CookiesPolicyPage = lazy(() => import('../pages/CookiesPolicyPage/CookiesPolicyPage'));
const PaymentPolicyPage = lazy(() => import('../pages/PaymentPolicyPage/PaymentPolicyPage'));
const PublicOfferPage = lazy(() => import('../pages/PublicOfferPage/PublicOfferPage'));
const ClubPage = lazy(() => import('../pages/ClubPage/ClubPage'));
const ClubWelcomePage = lazy(() => import('../pages/ClubWelcomePage/ClubWelcomePage'));
const ClubAppPage = lazy(() => import('../pages/ClubAppPage/ClubAppPage'));

export const router = createBrowserRouter([
  {
    path: '/',
    element: (
      <ModalProvider>
        {/* Mounted above every page, so it survives each move between them. */}
        <MetaPixelPageViews />
        {/* Here too: the course player and the editor have no shared layout to sit in. */}
        <CookieConsentBanner />
        <Outlet />
      </ModalProvider>
    ),
    errorElement: <NotFoundPage />,
    children: [
      /** Кабінет клубу відкривається всередині Telegram: без шапки й підвалу сайту. */
      { path: ROUTES.CLUB_APP, element: <ClubAppPage /> },
      {
        path: ROUTES.HOME,
        element: <SharedLayout />,
        children: [
          { index: true, element: <HomePage /> },
          {
            path: ROUTES.PURCHES_SUCCESS,
            element: (
              <PrivateGuard>
                <SuccessPurchase />
              </PrivateGuard>
            ),
          },
          {
            path: ROUTES.PURCHES_CANCEL,
            element: (
              <PrivateGuard>
                <CancelPurchase />
              </PrivateGuard>
            ),
          },
          {
            path: ROUTES.COURSE_MANAGEMENT,
            element: (
              <PrivateGuard>
                <CourseManagmentPage />
              </PrivateGuard>
            ),
          },
          {
            path: ROUTES.TEACHER_STUDENTS,
            element: (
              <PrivateGuard>
                <TeacherStudentsPage />
              </PrivateGuard>
            ),
          },
          {
            path: ROUTES.TEACHER_COURSES_CREATE,
            element: (
              <PrivateGuard>
                <CourseManagmentPage />
              </PrivateGuard>
            ),
          },
          {
            path: ROUTES.TEACHER_COURSES_EDIT,
            element: (
              <PrivateGuard>
                <CourseManagmentPage />
              </PrivateGuard>
            ),
          },
          {
            path: ROUTES.COURSES,
            element: <CoursesCatalogPage />,
          },
          {
            path: ROUTES.PRIVACY,
            element: <PrivacyPolicyPage />,
          },
          {
            path: ROUTES.TERMS,
            element: <TermsOfServicePage />,
          },
          {
            path: ROUTES.COOKIES,
            element: <CookiesPolicyPage />,
          },
          {
            path: ROUTES.PAYMENT,
            element: <PaymentPolicyPage />,
          },
          {
            path: ROUTES.OFFER,
            element: <PublicOfferPage />,
          },
          {
            path: ROUTES.CLUB,
            element: <ClubPage />,
          },
          {
            path: ROUTES.CLUB_WELCOME,
            element: <ClubWelcomePage />,
          },
          {
            path: ROUTES.MY_LEARNING,
            element: (
              <PrivateGuard>
                <MyLearningPage />
              </PrivateGuard>
            ),
          },
          {
            path: ROUTES.VOCABULARY,
            element: (
              <PrivateGuard>
                <VocabularyPage />
              </PrivateGuard>
            ),
          },
          {
            path: ROUTES.COURSE,
            element: (
              <PrivateGuard>
                <CoursePage />
              </PrivateGuard>
            ),
          },
          {
            path: ROUTES.NOT_FOUND,
            element: <NotFoundPage />,
          },
          {
            path: '*',
            element: <NotFoundPage />,
          },
        ],
      },
    ],
  },
]);
