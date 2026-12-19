import { apiInstance } from './apiInstance';
import { API_ENDPOINTS } from './apiEndpoints';

export type ClubPlan = 'month' | 'quarter';

export type ClubOffer = {
  sales_open: boolean;
  sales_open_at: string;
  founder: boolean;
  founder_deadline: string;
  founder_seats_left: number;
  prices: Record<ClubPlan, number>;
  regular_prices: Record<ClubPlan, number>;
};

export type ClubCheckoutStatus = {
  status: 'pending' | 'paid' | 'failed';
  paid_until: string | null;
  join_url: string | null;
};

/**
 * Клуб купують без акаунта, лише за поштою, тому всі три виклики публічні.
 * Що й за скільки списати, вирішує сервер: тут лише показ.
 */
export const clubApi = {
  getOffer: async (): Promise<ClubOffer> => {
    const response = await apiInstance.get<ClubOffer>(API_ENDPOINTS.club.offer);
    return response.data;
  },

  checkout: async (payload: {
    email: string;
    plan: ClubPlan;
  }): Promise<{ url: string; order_reference: string }> => {
    const response = await apiInstance.post<{ url: string; order_reference: string }>(
      API_ENDPOINTS.club.checkout,
      payload,
    );
    return response.data;
  },

  status: async (orderReference: string): Promise<ClubCheckoutStatus> => {
    const response = await apiInstance.post<ClubCheckoutStatus>(API_ENDPOINTS.club.status, {
      order_reference: orderReference,
    });
    return response.data;
  },
};
