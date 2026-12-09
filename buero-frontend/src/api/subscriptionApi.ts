import {
  CheckoutSessionResponse,
  CreateCheckoutSessionPayload,
  GetMyCourseAccessResponse,
  GetMyPaymentsResponse,
  SyncCheckoutResponse,
} from '@/types/api/subscriptionApi.types';
import { consentForCheckout, readMetaCookies } from '@/analytics';
import { apiInstance } from './apiInstance';
import { API_ENDPOINTS } from './apiEndpoints';

export const subscriptionApi = {
  syncCheckoutSession: async (orderReference: string): Promise<SyncCheckoutResponse> => {
    const response = await apiInstance.post<SyncCheckoutResponse>(
      API_ENDPOINTS.subscriptions.syncCheckout,
      { order_reference: orderReference },
    );
    return response.data;
  },

  getMyAccess: async () => {
    const response = await apiInstance.get<GetMyCourseAccessResponse>(
      API_ENDPOINTS.subscriptions.myAccess,
    );
    return response.data;
  },

  createCheckoutSession: async (
    payload: CreateCheckoutSessionPayload,
  ): Promise<CheckoutSessionResponse> => {
    /**
     * Read here rather than at the three buttons that start a payment - the catalogue's
     * checkout button, and the sign-up and log-in panels that continue into one. All of
     * them go through this call, so this is the one place that cannot be forgotten.
     */
    const response = await apiInstance.post<CheckoutSessionResponse>(
      API_ENDPOINTS.subscriptions.checkout,
      {
        course_id: payload.courseId,
        success_url: payload.successUrl,
        cancel_url: payload.cancelUrl,
        ...readMetaCookies(),
        /**
         * Sent so the answer reaches the server too. Turning the pixel down leaves no
         * Meta cookies to send, but the purchase the server reports carries a hash of the
         * address as well, and only this stops that.
         *
         * An unanswered banner is sent as such rather than as a refusal: both stop the
         * event, but only one of them is a sale worth trying to win back.
         */
        ads_consent: consentForCheckout(),
      },
    );
    return response.data;
  },

  getMyPayments: async (): Promise<GetMyPaymentsResponse> => {
    const response = await apiInstance.get<GetMyPaymentsResponse>(
      API_ENDPOINTS.payments.myPayments,
    );
    return response.data;
  },
};
