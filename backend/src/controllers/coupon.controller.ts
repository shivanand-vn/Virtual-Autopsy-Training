import { Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../config/prisma.js';
import { sendSuccess, sendError } from '../utils/response.js';
import {
  getCouponLifecycleStatus,
  normalizeCouponCode,
  validateCouponForUser,
} from '../services/coupon.service.js';
import { formatMoney, getMinStripeChargeMinor, toMinorUnits } from '../services/stripe.service.js';

const couponBodySchema = z.object({
  code: z
    .string()
    .trim()
    .min(3, 'Coupon code must be at least 3 characters')
    .max(32, 'Coupon code cannot exceed 32 characters')
    .regex(/^[A-Za-z0-9_-]+$/, 'Coupon code may only contain letters, numbers, underscores, or hyphens'),
  description: z.string().trim().max(240).optional().nullable(),
  discountPercent: z.coerce
    .number()
    .int('Discount percentage must be a whole number')
    .min(1, 'Discount must be at least 1%')
    .max(100, 'Discount cannot exceed 100%'),
  validFrom: z.string().optional().nullable(),
  validUntil: z.string().optional().nullable(),
  maxUses: z.preprocess(
    (v) => (v === '' || v === null || v === undefined ? null : Number(v)),
    z.number().int().min(1, 'Maximum uses must be at least 1').nullable()
  ),
  singleUsePerUser: z.boolean().optional().default(true),
  isActive: z.boolean().optional().default(true),
  courseId: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
    z.string().uuid().nullable().optional()
  ),
});

const couponUpdateSchema = couponBodySchema.partial();

const validateCouponRequestSchema = z.object({
  courseId: z.string().min(1, 'Course ID is required'),
  code: z.string().min(1, 'Coupon code is required'),
});

/**
 * Student: Preview & validate an admin-shared coupon code before Stripe Checkout
 */
export async function validateCouponPreview(req: Request, res: Response): Promise<void> {
  try {
    const user = (req as any).user;
    if (!user?.userId) {
      sendError(res, 'Authentication required to apply a coupon code.', 401);
      return;
    }

    const parsed = validateCouponRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      sendError(res, parsed.error.issues.map((i) => i.message).join(', '), 400);
      return;
    }

    const result = await validateCouponForUser({
      code: parsed.data.code,
      courseId: parsed.data.courseId,
      userId: user.userId,
    });

    if (!result.valid) {
      sendError(res, result.error || 'Invalid coupon code.', 400);
      return;
    }

    sendSuccess(res, result, 'Coupon applied successfully.');
  } catch (error: any) {
    console.error('Error validating coupon preview:', error);
    sendError(res, error.message || 'Failed to validate coupon code.', 500);
  }
}

/**
 * Admin: List all coupons with lifecycle status, course details & redemption log
 */
export async function getAdminCoupons(_req: Request, res: Response): Promise<void> {
  try {
    const coupons = await prisma.coupon.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        course: {
          select: { id: true, title: true, fee: true, currency: true },
        },
        redemptions: {
          orderBy: { createdAt: 'desc' },
          take: 25,
          include: {
            user: {
              select: { id: true, fullName: true, email: true },
            },
            payment: {
              select: {
                id: true,
                transactionRef: true,
                amount: true,
                status: true,
                paidAt: true,
              },
            },
          },
        },
      },
    });

    const enriched = coupons.map((c) => ({
      ...c,
      lifecycleStatus: getCouponLifecycleStatus(c),
    }));

    sendSuccess(res, { coupons: enriched });
  } catch (error: any) {
    console.error('Error fetching coupons:', error);
    sendError(res, error.message || 'Failed to fetch coupon codes.', 500);
  }
}

/**
 * Admin: Create a new discount coupon code
 */
export async function createAdminCoupon(req: Request, res: Response): Promise<void> {
  try {
    const adminUser = (req as any).user;
    const parsed = couponBodySchema.safeParse(req.body);
    if (!parsed.success) {
      sendError(res, parsed.error.issues.map((i) => i.message).join(', '), 400);
      return;
    }

    const data = parsed.data;
    const code = normalizeCouponCode(data.code);

    const existing = await prisma.coupon.findUnique({ where: { code } });
    if (existing) {
      sendError(res, `Coupon code "${code}" already exists. Choose a unique code.`, 409);
      return;
    }

    const validFrom = data.validFrom ? new Date(data.validFrom) : new Date();
    const validUntil = data.validUntil ? new Date(data.validUntil) : null;

    if (Number.isNaN(validFrom.getTime())) {
      sendError(res, 'Invalid start date/time provided.', 400);
      return;
    }
    if (validUntil && Number.isNaN(validUntil.getTime())) {
      sendError(res, 'Invalid expiration date/time provided.', 400);
      return;
    }
    if (validUntil && validUntil <= validFrom) {
      sendError(res, 'Expiration date/time must be later than the start date/time.', 400);
      return;
    }

    if (data.courseId) {
      const targetCourse = await prisma.course.findUnique({
        where: { id: data.courseId },
        select: { id: true, fee: true, currency: true },
      });
      if (!targetCourse) {
        sendError(res, 'Selected target course was not found.', 404);
        return;
      }

      if (data.discountPercent < 100) {
        const cur = targetCourse.currency || 'GBP';
        const origMinor = toMinorUnits(Number(targetCourse.fee), cur);
        const payableMinor = origMinor - Math.round((origMinor * data.discountPercent) / 100);
        const minStripe = getMinStripeChargeMinor(cur);
        if (payableMinor < minStripe) {
          sendError(
            res,
            `Discount leaves ${formatMoney(payableMinor, cur)}, below Stripe minimum charge of ${formatMoney(minStripe, cur)}. Choose 100% for free access or lower the discount.`,
            400
          );
          return;
        }
      }
    }

    const coupon = await prisma.coupon.create({
      data: {
        code,
        description: data.description || null,
        discountPercent: data.discountPercent,
        validFrom,
        validUntil,
        maxUses: data.maxUses ?? null,
        singleUsePerUser: data.singleUsePerUser ?? true,
        isActive: data.isActive ?? true,
        courseId: data.courseId ?? null,
        createdByUserId: adminUser?.userId || null,
      },
      include: {
        course: { select: { id: true, title: true, fee: true, currency: true } },
      },
    });

    sendSuccess(
      res,
      { coupon: { ...coupon, lifecycleStatus: getCouponLifecycleStatus(coupon) } },
      `Coupon code ${coupon.code} created successfully.`,
      201
    );
  } catch (error: any) {
    console.error('Error creating coupon:', error);
    sendError(res, error.message || 'Failed to create coupon code.', 500);
  }
}

/**
 * Admin: Update / toggle an existing coupon
 */
export async function updateAdminCoupon(req: Request, res: Response): Promise<void> {
  try {
    const id = String(req.params.id);
    const existing = await prisma.coupon.findUnique({ where: { id } });
    if (!existing) {
      sendError(res, 'Coupon not found.', 404);
      return;
    }

    const parsed = couponUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      sendError(res, parsed.error.issues.map((i) => i.message).join(', '), 400);
      return;
    }

    const data = parsed.data;
    const nextCode = data.code ? normalizeCouponCode(data.code) : existing.code;
    if (nextCode !== existing.code) {
      const collision = await prisma.coupon.findUnique({ where: { code: nextCode } });
      if (collision) {
        sendError(res, `Coupon code "${nextCode}" already exists.`, 409);
        return;
      }
    }

    const nextValidFrom =
      data.validFrom !== undefined ? (data.validFrom ? new Date(data.validFrom) : existing.validFrom) : existing.validFrom;
    const nextValidUntil =
      data.validUntil !== undefined ? (data.validUntil ? new Date(data.validUntil) : null) : existing.validUntil;

    if (nextValidUntil && nextValidUntil <= nextValidFrom) {
      sendError(res, 'Expiration date/time must be later than the start date/time.', 400);
      return;
    }

    const nextMaxUses = data.maxUses !== undefined ? data.maxUses : existing.maxUses;
    if (nextMaxUses !== null && nextMaxUses < existing.usedCount) {
      sendError(
        res,
        `Maximum uses (${nextMaxUses}) cannot be lower than current redemptions (${existing.usedCount}).`,
        400
      );
      return;
    }

    const updated = await prisma.coupon.update({
      where: { id },
      data: {
        code: nextCode,
        description: data.description !== undefined ? data.description : existing.description,
        discountPercent: data.discountPercent ?? existing.discountPercent,
        validFrom: nextValidFrom,
        validUntil: nextValidUntil,
        maxUses: nextMaxUses,
        singleUsePerUser: data.singleUsePerUser ?? existing.singleUsePerUser,
        isActive: data.isActive ?? existing.isActive,
        courseId: data.courseId !== undefined ? data.courseId : existing.courseId,
      },
      include: {
        course: { select: { id: true, title: true, fee: true, currency: true } },
      },
    });

    sendSuccess(
      res,
      { coupon: { ...updated, lifecycleStatus: getCouponLifecycleStatus(updated) } },
      'Coupon updated successfully.'
    );
  } catch (error: any) {
    console.error('Error updating coupon:', error);
    sendError(res, error.message || 'Failed to update coupon.', 500);
  }
}

/**
 * Admin: Delete a coupon code (historical payment records retain couponCode text safely)
 */
export async function deleteAdminCoupon(req: Request, res: Response): Promise<void> {
  try {
    const id = String(req.params.id);
    const existing = await prisma.coupon.findUnique({ where: { id } });
    if (!existing) {
      sendError(res, 'Coupon not found.', 404);
      return;
    }

    await prisma.coupon.delete({ where: { id } });
    sendSuccess(res, { id }, `Coupon ${existing.code} deleted.`);
  } catch (error: any) {
    console.error('Error deleting coupon:', error);
    sendError(res, error.message || 'Failed to delete coupon.', 500);
  }
}
