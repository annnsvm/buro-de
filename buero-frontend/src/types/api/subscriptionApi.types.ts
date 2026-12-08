type SubscriptionAccessType = 'trial' | 'purchase' | 'subscription';

type SubscriptionStatus = 'none' | 'trialing' | 'active' | 'canceled' | 'past_due' | 'incomplete';

interface CourseAccessDTO {
  id: string;
  courseId: string;
  accessType: SubscriptionAccessType;
  currentPeriodEnd?: string | null;
  trialEndsAt?: string | null;
  paymentId?: string | null;
  subscriptionId?: string | null;
  createdAt: string;
  canceledAt?: string | null;
}

type GetMyCourseAccessResponse = CourseAccessDTO[];

interface SubscriptionSummary {
  status: SubscriptionStatus;
  currentPeriodEnd?: string | null;
  trialEndsAt?: string | null;
}

interface PaymentDTO {
  id: string;
  userId: string;
  courseId: string | null;
  subscriptionId: string | null;
  provider: string;
  orderReference?: string | null;
  stripeInvoiceId?: string | null;
  amount: number;
  currency: string;
  status: 'succeeded' | 'paid' | 'pending' | 'failed' | 'canceled' | string;
  created_at: string;
}

type GetMyPaymentsResponse = PaymentDTO[];

interface CreateCheckoutSessionPayload {
  courseId: string;
  successUrl?: string;
  cancelUrl?: string;
}

interface CheckoutSessionResponse {
  url: string;
  order_reference: string;
}

/**
 * What the server will let us tell Meta Ads about this order.
 *
 * Present only in the one reply that first saw the payment confirmed, so a refresh of the
 * success page, the poll that runs while WayForPay decides, or the same link opened again
 * next week all come back without it. The permission is the field's presence; the page
 * never decides for itself whether to send the event.
 */
interface SyncCheckoutPurchase {
  value: number;
  /** ISO 4217, upper case, as Meta requires it. */
  currency: string;
  /** Sent as the event id, so Meta drops a duplicate even if one gets through. */
  order_reference: string;
}

interface SyncCheckoutResponse {
  ok: boolean;
  status: string;
  purchase?: SyncCheckoutPurchase;
}

export type {
  CourseAccessDTO,
  GetMyCourseAccessResponse,
  SubscriptionSummary,
  PaymentDTO,
  GetMyPaymentsResponse,
  CreateCheckoutSessionPayload,
  CheckoutSessionResponse,
  SyncCheckoutResponse,
  SyncCheckoutPurchase,
};
