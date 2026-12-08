import {
  CheckoutSessionResponse,
  CreateCheckoutSessionPayload,
  GetMyCourseAccessResponse,
  GetMyPaymentsResponse,
  SyncCheckoutResponse,
} from '@/types/api/subscriptionApi.types';
import { readMetaCookies } from '@/analytics/metaPixel';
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
