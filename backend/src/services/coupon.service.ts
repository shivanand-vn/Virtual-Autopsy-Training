import { prisma } from '../config/prisma.js';
import {
  formatMoney,
  getMinStripeChargeMinor,
  toMinorUnits,
} from './stripe.service.js';

export interface CouponCandidate {
  id: string;
  code: string;
  description: string | null;
  discountPercent: number;
  isActive: boolean;
  validFrom: Date;
  validUntil: Date | null;
  maxUses: number | null;
  usedCount: number;
  singleUsePerUser: boolean;
  courseId: string | null;
}

export interface CouponEvaluationResult {
  valid: boolean;
  error?: string;
  couponId?: string;
  code?: string;
  discountPercent?: number;
  originalAmountMinor?: number;
  discountAmountMinor?: number;
  finalAmountMinor?: number;
  originalFormatted?: string;
  discountFormatted?: string;
  finalFormatted?: string;
  isFreeUnlock?: boolean;
}

export function normalizeCouponCode(rawCode: string): string {
  return rawCode.trim().toUpperCase().replace(/\s+/g, '');
}

export function getCouponLifecycleStatus(
  coupon: Pick<CouponCandidate, 'isActive' | 'validFrom' | 'validUntil' | 'maxUses' | 'usedCount'>,
  now = new Date()
): 'ACTIVE' | 'PAUSED' | 'SCHEDULED' | 'EXPIRED' | 'DEPLETED' {
  if (!coupon.isActive) return 'PAUSED';
  if (coupon.validFrom > now) return 'SCHEDULED';
  if (coupon.validUntil && coupon.validUntil < now) return 'EXPIRED';
  if (coupon.maxUses !== null && coupon.usedCount >= coupon.maxUses) return 'DEPLETED';
  return 'ACTIVE';
}

export function evaluateCouponDiscount({
  coupon,
  courseId,
  courseFee,
  currency,
  userAlreadyRedeemed,
  now = new Date(),
}: {
  coupon: CouponCandidate;
  courseId: string;
  courseFee: number;
  currency: string;
  userAlreadyRedeemed: boolean;
  now?: Date;
}): CouponEvaluationResult {
  if (!coupon.isActive) {
    return { valid: false, error: 'This coupon code is currently inactive.' };
  }

  if (coupon.validFrom > now) {
    return {
      valid: false,
      error: `This coupon code becomes active on ${coupon.validFrom.toLocaleDateString('en-GB')}.`,
    };
  }

  if (coupon.validUntil && coupon.validUntil < now) {
    return { valid: false, error: 'This coupon code has expired.' };
  }

  if (coupon.courseId && coupon.courseId !== courseId) {
    return { valid: false, error: 'This coupon code is not valid for the selected course.' };
  }

  if (coupon.maxUses !== null && coupon.usedCount >= coupon.maxUses) {
    return { valid: false, error: 'This coupon code has reached its redemption limit.' };
  }

  if (coupon.singleUsePerUser && userAlreadyRedeemed) {
    return { valid: false, error: 'You have already redeemed this coupon code.' };
  }

  if (coupon.discountPercent < 1 || coupon.discountPercent > 100) {
    return { valid: false, error: 'Coupon discount configuration is invalid.' };
  }

  const originalAmountMinor = toMinorUnits(courseFee, currency);
  const discountAmountMinor = Math.round((originalAmountMinor * coupon.discountPercent) / 100);
  const finalAmountMinor = Math.max(0, originalAmountMinor - discountAmountMinor);
  const isFreeUnlock = finalAmountMinor === 0;
  const minStripeMinor = getMinStripeChargeMinor(currency);

  if (!isFreeUnlock && finalAmountMinor < minStripeMinor) {
    return {
      valid: false,
      error: `Payable balance after discount must be either free (100%) or at least ${formatMoney(minStripeMinor, currency)}.`,
    };
  }

  return {
    valid: true,
    couponId: coupon.id,
    code: coupon.code,
    discountPercent: coupon.discountPercent,
    originalAmountMinor,
    discountAmountMinor,
    finalAmountMinor,
    originalFormatted: formatMoney(originalAmountMinor, currency),
    discountFormatted: formatMoney(discountAmountMinor, currency),
    finalFormatted: formatMoney(finalAmountMinor, currency),
    isFreeUnlock,
  };
}

export async function validateCouponForUser({
  code,
  courseId,
  userId,
}: {
  code: string;
  courseId: string;
  userId: string;
}): Promise<CouponEvaluationResult & { courseTitle?: string; currency?: string }> {
  const normalizedCode = normalizeCouponCode(code);
  if (!normalizedCode) {
    return { valid: false, error: 'Please enter a coupon code.' };
  }

  const course = await prisma.course.findUnique({
    where: { id: courseId },
    select: { id: true, title: true, fee: true, currency: true, status: true },
  });

  if (!course || course.status !== 'PUBLISHED') {
    return { valid: false, error: 'Course is not available for purchase.' };
  }

  const coupon = await prisma.coupon.findUnique({
    where: { code: normalizedCode },
  });

  if (!coupon) {
    return { valid: false, error: 'Invalid coupon code. Please check the spelling and try again.' };
  }

  const priorRedemption = await prisma.couponRedemption.findFirst({
    where: {
      couponId: coupon.id,
      userId,
    },
    select: { id: true },
  });

  const evaluation = evaluateCouponDiscount({
    coupon,
    courseId: course.id,
    courseFee: Number(course.fee),
    currency: course.currency || 'GBP',
    userAlreadyRedeemed: Boolean(priorRedemption),
  });

  return {
    ...evaluation,
    courseTitle: course.title,
    currency: course.currency || 'GBP',
  };
}
