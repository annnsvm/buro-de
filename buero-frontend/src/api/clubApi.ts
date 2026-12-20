import { apiInstance } from './apiInstance';
import { API_ENDPOINTS } from './apiEndpoints';

export type ClubPlan = 'month' | 'quarter' | 'half';

export type ClubOffer = {
  sales_open: boolean;
  sales_open_at: string;
  /** Коли закривається вікно продажів (старий бекенд цього поля не має). */
  sales_close_at?: string | null;
  /** Вікно вже закрилося: новим - лист очікування, учасникам - продовження. */
  sales_closed?: boolean;
  founder: boolean;
  founder_deadline: string;
  founder_seats_left: number;
  /** Скільки ще засновників отримають 15 хв у Zoom. */
  founder_gift_left?: number;
  /** half може не прийти від старого бекенду: тоді тариф просто не показуємо. */
  prices: Partial<Record<ClubPlan, number>>;
  regular_prices: Partial<Record<ClubPlan, number>>;
};

export type ClubAppProfile = {
  status: 'member' | 'expired' | 'unknown';
  first_name: string | null;
  paid_until: string | null;
  founder: boolean;
  member_since: string | null;
  half_lesson_gift: boolean;
  /** Початок поточного оплаченого періоду (для смужки до кінця доступу). */
  period_start?: string | null;
  renew_url: string;
  club_url: string;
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
  /** Особистий кабінет у Telegram: сервер перевіряє підпис initData і віддає статус. */
  getAppProfile: async (initData: string): Promise<ClubAppProfile> => {
    const response = await apiInstance.post<ClubAppProfile>(API_ENDPOINTS.club.appMe, {
      init_data: initData,
    });
    return response.data;
  },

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
