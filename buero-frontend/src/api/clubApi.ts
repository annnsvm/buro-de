import { apiInstance } from './apiInstance';
import { API_ENDPOINTS } from './apiEndpoints';

export type ClubPlan = 'month' | 'quarter' | 'half';

export type ClubOffer = {
  sales_open: boolean;
  /** Null: дату відкриття ще не оголосили, сторінка пише «скоро». */
  sales_open_at: string | null;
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
  /** Запис на урок 1 на 1 (Cal.com). Старий сервер поля не дає. */
  private_lesson_url?: string | null;
};

export type ClubCheckoutStatus = {
  status: 'pending' | 'paid' | 'failed';
  paid_until: string | null;
  join_url: string | null;
};

export type ClubShopItemKey =
  | 'streakFreeze'
  | 'voiceReply'
  | 'lessonForever'
  | 'freeMonth'
  | 'liveFirst'
  | 'privateLesson'
  | 'fullCourse';

export type ClubCabinetProfile = {
  display_name: string | null;
  city: string | null;
  profession: string | null;
  german_level: string | null;
  looking_for: string[];
  about: string | null;
  show_in_directory: boolean;
  filled?: boolean;
};

export type ClubRequestType = 'mission' | 'shop' | 'reward';

/** Кабінет v3: брецелі, драбина, рівні, місія, сезон, магазин, рейтинг. */
export type ClubCabinet = {
  pretzels: number;
  ladder_step: number;
  ladder_rewards: number[];
  level: number;
  level_key: string;
  paid_months: number;
  levels: {
    level: number;
    key: string;
    secret: boolean;
    open: boolean;
    claimed: boolean;
    /** Подарунок уже видано. Старий сервер поля не дає. */
    received?: boolean;
  }[];
  route_answers: Record<string, string> | null;
  profile: ClubCabinetProfile;
  history: { amount: number; kind: string; reason: string; at: string }[];
  requests: {
    number: number;
    type: ClubRequestType;
    item: string;
    cost: number;
    status: 'pending' | 'done' | 'rejected';
    at: string;
  }[];
  mission: {
    text: string | null;
    week_key: string;
    sent: boolean;
    /** Стан місії цього тижня. Старий сервер його не дає: тоді судимо за sent. */
    status?: 'none' | 'pending' | 'done' | 'rejected';
    reward: number;
  };
  next_meeting_at: string | null;
  recordings: (string | null)[];
  season: {
    number: number;
    key: string;
    start: string;
    end: string;
    week: number;
    pass: Record<'zoom' | 'mission' | 'voice', { done: number; need: number }>;
  };
  shop: { key: ClubShopItemKey; cost: number }[];
  referral_link: string | null;
  rating: { place: number; name: string | null; pretzels: number; me: boolean }[];
};

export type ClubDirectoryEntry = {
  id: string;
  name: string;
  city: string | null;
  profession: string | null;
  german_level: string | null;
  looking_for: string[];
  about: string | null;
  level_key: string;
  username: string | null;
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

  getCabinet: async (initData: string): Promise<ClubCabinet> => {
    const response = await apiInstance.post<ClubCabinet>(API_ENDPOINTS.club.appCabinet, {
      init_data: initData,
    });
    return response.data;
  },

  saveRoute: async (initData: string, answers: Record<string, string>) => {
    await apiInstance.post(API_ENDPOINTS.club.appRoute, { init_data: initData, answers });
  },

  saveProfile: async (initData: string, profile: ClubCabinetProfile) => {
    await apiInstance.post(API_ENDPOINTS.club.appProfile, { init_data: initData, profile });
  },

  directory: async (initData: string): Promise<ClubDirectoryEntry[]> => {
    const response = await apiInstance.post<ClubDirectoryEntry[]>(API_ENDPOINTS.club.appDirectory, {
      init_data: initData,
    });
    return response.data;
  },

  request: async (
    initData: string,
    payload: { type: ClubRequestType; item?: string; text?: string },
  ): Promise<{ number: number }> => {
    const response = await apiInstance.post<{ number: number }>(API_ENDPOINTS.club.appRequest, {
      init_data: initData,
      ...payload,
    });
    return response.data;
  },
};
