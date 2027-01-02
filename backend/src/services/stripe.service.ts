import Stripe from 'stripe';
import { env } from '../config/env.js';
import { prisma } from '../config/prisma.js';

const ZERO_DECIMAL_CURRENCIES = new Set([
  'BIF',
  'CLP',
  'DJF',
  'GNF',
  'JPY',
  'KMF',
  'KRW',
  'MGA',
  'PYG',
  'RWF',
  'UGX',
  'VND',
  'VUV',
  'XAF',
  'XOF',
  'XPF',
]);

let stripeClient: Stripe | null = null;
let cachedSecretKey: string | undefined;

export function getCurrencySymbol(currency?: string | null): string {
  const code = (currency || 'GBP').toUpperCase();
  if (code === 'USD') return '$';
  if (code === 'EUR') return '€';
  if (code === 'GBP') return '£';
  return `${code} `;
}

export function isZeroDecimalCurrency(currency?: string | null): boolean {
  return ZERO_DECIMAL_CURRENCIES.has((currency || 'GBP').toUpperCase());
}

export function toMinorUnits(amount: number, currency = 'GBP'): number {
  if (isZeroDecimalCurrency(currency)) {
    return Math.max(0, Math.round(amount));
  }
  return Math.max(0, Math.round(amount * 100));
}

export function formatMoney(minorUnits: number, currency = 'GBP'): string {
  const sym = getCurrencySymbol(currency);
  if (isZeroDecimalCurrency(currency)) {
    return `${sym}${minorUnits}`;
  }
  return `${sym}${(minorUnits / 100).toFixed(2)}`;
}

export function getMinStripeChargeMinor(currency = 'GBP'): number {
  const code = currency.toUpperCase();
  if (isZeroDecimalCurrency(code)) return 50;
  if (code === 'GBP') return 30;
  return 50;
}

export function getPaymentModeStatus(): {
  paymentsEnabled: boolean;
  stripeConfigured: boolean;
  mode: 'launching' | 'test' | 'live';
} {
  const secretKey = env.STRIPE_SECRET_KEY?.trim() || '';
  const stripeConfigured = Boolean(secretKey);

  if (!env.PAYMENTS_ENABLED || !stripeConfigured) {
    return {
      paymentsEnabled: false,
      stripeConfigured,
      mode: 'launching',
    };
  }

  return {
    paymentsEnabled: true,
    stripeConfigured: true,
    mode: secretKey.startsWith('sk_live_') ? 'live' : 'test',
  };
}

export function getStripeClient(): Stripe {
  const key = env.STRIPE_SECRET_KEY?.trim();
  if (!key) {
    throw new Error('Stripe is not configured yet (STRIPE_SECRET_KEY is missing).');
  }
  if (!stripeClient || cachedSecretKey !== key) {
    stripeClient = new Stripe(key, {
      timeout: 10000,
      maxNetworkRetries: 1,
    });
    cachedSecretKey = key;
  }
  return stripeClient;
}

export async function getOrCreateStripeCustomer({
  userId,
  email,
  fullName,
  existingCustomerId,
}: {
  userId: string;
  email: string;
  fullName: string;
  existingCustomerId?: string | null;
}): Promise<string> {
  const stripe = getStripeClient();

  if (existingCustomerId) {
    try {
      const existing = await stripe.customers.retrieve(existingCustomerId);
      if (!('deleted' in existing && existing.deleted)) {
        return existing.id;
      }
    } catch (err: any) {
      // Recreate cleanly when moving between Test and Live Stripe accounts
      if (err?.code !== 'resource_missing' && err?.statusCode !== 404) {
        throw err;
      }
    }
  }

  const created = await stripe.customers.create({
    email,
    name: fullName,
    metadata: { userId },
  });

  await prisma.user.update({
    where: { id: userId },
    data: { stripeCustomerId: created.id },
  });

  return created.id;
}

export async function createCourseCheckoutSession({
  paymentId,
  userId,
  courseId,
  courseTitle,
  courseDescription,
  currency,
  finalAmountMinor,
  customerId,
  customerEmail,
  couponId,
  couponCode,
  discountPercent,
}: {
  paymentId: string;
  userId: string;
  courseId: string;
  courseTitle: string;
  courseDescription?: string | null;
  currency: string;
  finalAmountMinor: number;
  customerId?: string | null;
  customerEmail?: string;
  couponId?: string | null;
  couponCode?: string | null;
  discountPercent?: number | null;
}): Promise<Stripe.Checkout.Session> {
  const stripe = getStripeClient();
  const normalizedCurrency = (currency || 'GBP').toLowerCase();

  const productName =
    couponCode && discountPercent
      ? `${courseTitle} (Coupon ${couponCode}: ${discountPercent}% OFF)`
      : courseTitle;

  const metadata: Record<string, string> = {
    paymentId,
    userId,
    courseId,
    ...(couponId ? { couponId } : {}),
    ...(couponCode ? { couponCode } : {}),
  };

  const expiresAt = Math.floor(Date.now() / 1000) + 30 * 60;

  const basePayload: Stripe.Checkout.SessionCreateParams = {
    mode: 'payment',
    allow_promotion_codes: false,
    client_reference_id: paymentId,
    expires_at: expiresAt,
    line_items: [
      {
        price_data: {
          currency: normalizedCurrency,
          unit_amount: finalAmountMinor,
          product_data: {
            name: productName,
            ...(courseDescription ? { description: courseDescription.slice(0, 250) } : {}),
          },
        },
        quantity: 1,
      },
    ],
    metadata,
    payment_intent_data: {
      metadata,
    },
    success_url: `${env.FRONTEND_URL}/payment/success?session_id={CHECKOUT_SESSION_ID}&courseId=${encodeURIComponent(courseId)}`,
    cancel_url: `${env.FRONTEND_URL}/payment/${encodeURIComponent(courseId)}?canceled=true`,
  };

  if (customerId) {
    try {
      return await stripe.checkout.sessions.create({
        ...basePayload,
        customer: customerId,
      });
    } catch (err: any) {
      // Stale customer ID (e.g., switched Test/Live account): seamlessly create new Customer during Checkout
      if (err?.code !== 'resource_missing' && err?.statusCode !== 404) {
        throw err;
      }
    }
  }

  return stripe.checkout.sessions.create({
    ...basePayload,
    ...(customerEmail ? { customer_email: customerEmail } : {}),
    customer_creation: 'always',
  });
}

export async function retrieveCheckoutSession(sessionId: string): Promise<Stripe.Checkout.Session> {
  const stripe = getStripeClient();
  return stripe.checkout.sessions.retrieve(sessionId, {
    expand: ['payment_intent.latest_charge'],
  });
}

export function constructWebhookEvent(rawBody: Buffer, signature: string): Stripe.Event {
  const stripe = getStripeClient();
  const webhookSecret = env.STRIPE_WEBHOOK_SECRET?.trim();
  if (!webhookSecret) {
    throw new Error('STRIPE_WEBHOOK_SECRET is missing.');
  }
  return stripe.webhooks.constructEvent(rawBody, signature, webhookSecret);
}
