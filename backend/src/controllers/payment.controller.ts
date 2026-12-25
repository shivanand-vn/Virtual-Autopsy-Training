import crypto from 'node:crypto';
import { Request, Response } from 'express';
import Stripe from 'stripe';
import { z } from 'zod';
import { prisma } from '../config/prisma.js';
import { sendCoursePurchaseReceiptEmail } from '../services/email.service.js';
import { sendSuccess, sendError } from '../utils/response.js';
import {
  constructWebhookEvent,
  createCourseCheckoutSession,
  formatMoney,
  getOrCreateStripeCustomer,
  getPaymentModeStatus,
  getStripeClient,
  retrieveCheckoutSession,
  toMinorUnits,
} from '../services/stripe.service.js';
import { validateCouponForUser } from '../services/coupon.service.js';

const checkoutSessionSchema = z.object({
  courseId: z.string().min(1, 'Course ID is required'),
  couponCode: z.string().optional().nullable(),
});

function generateTransactionRef(prefix = 'VA-STR'): string {
  const token = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `${prefix}-${token}`;
}

function formatDateEnGb(date = new Date()): string {
  return date.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function formatPaymentMethodLabel(charge?: Stripe.Charge | null): {
  paymentMethod: string;
  cardLast4: string | null;
} {
  const card = charge?.payment_method_details?.card;
  if (card) {
    const brand = card.brand ? `${card.brand.charAt(0).toUpperCase()}${card.brand.slice(1)}` : 'Card';
    const last4 = card.last4 || null;
    return {
      paymentMethod: last4 ? `${brand} •••• ${last4}` : `Stripe ${brand}`,
      cardLast4: last4,
    };
  }
  const type = charge?.payment_method_details?.type;
  return {
    paymentMethod: type ? `Stripe (${type})` : 'Stripe Checkout',
    cardLast4: null,
  };
}

async function activateEnrollmentForPayment(
  tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0],
  userId: string,
  courseId: string
) {
  const enrollment = await tx.enrollment.upsert({
    where: {
      userId_courseId: { userId, courseId },
    },
    update: {
      status: 'ACTIVE',
    },
    create: {
      userId,
      courseId,
      status: 'ACTIVE',
    },
  });

  const firstModule = await tx.module.findFirst({
    where: { courseId },
    orderBy: { order: 'asc' },
    select: { id: true },
  });

  if (firstModule) {
    await tx.courseProgress.upsert({
      where: {
        userId_moduleId: {
          userId,
          moduleId: firstModule.id,
        },
      },
      update: {},
      create: {
        userId,
        moduleId: firstModule.id,
        isCompleted: false,
        lastVideoTimestamp: 0,
      },
    });
  }

  return enrollment;
}

async function recordCouponRedemption(
  tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0],
  couponId: string,
  userId: string,
  paymentId: string
) {
  const existingRedemption = await tx.couponRedemption.findUnique({
    where: { paymentId },
  });
  if (existingRedemption) return;

  await tx.couponRedemption.create({
    data: {
      couponId,
      userId,
      paymentId,
    },
  });

  await tx.coupon.update({
    where: { id: couponId },
    data: {
      usedCount: { increment: 1 },
    },
  });
}

async function extractChargeDetailsFromSession(session: Stripe.Checkout.Session): Promise<{
  paymentIntentId: string | null;
  receiptUrl: string | null;
  paymentMethod: string;
  cardLast4: string | null;
}> {
  let paymentIntentId: string | null = null;
  let latestCharge: Stripe.Charge | null = null;

  if (typeof session.payment_intent === 'string') {
    paymentIntentId = session.payment_intent;
    try {
      const pi = await getStripeClient().paymentIntents.retrieve(paymentIntentId, {
        expand: ['latest_charge'],
      });
      if (pi.latest_charge && typeof pi.latest_charge !== 'string') {
        latestCharge = pi.latest_charge;
      }
    } catch (err) {
      console.warn('Could not expand PaymentIntent latest_charge:', err);
    }
  } else if (session.payment_intent && typeof session.payment_intent === 'object') {
    paymentIntentId = session.payment_intent.id;
    if (
      session.payment_intent.latest_charge &&
      typeof session.payment_intent.latest_charge !== 'string'
    ) {
      latestCharge = session.payment_intent.latest_charge;
    }
  }

  const { paymentMethod, cardLast4 } = formatPaymentMethodLabel(latestCharge);
  return {
    paymentIntentId,
    receiptUrl: latestCharge?.receipt_url || null,
    paymentMethod,
    cardLast4,
  };
}

/**
 * Idempotent fulfillment for a paid Stripe Checkout Session.
 * Safe against concurrent webhook + success redirect calls.
 */
async function fulfillPaidCheckoutSession(session: Stripe.Checkout.Session) {
  const paymentIdHint = session.metadata?.paymentId || session.client_reference_id;

  const paymentRecord = paymentIdHint
    ? await prisma.payment.findUnique({
        where: { id: paymentIdHint },
        include: { course: { select: { id: true, title: true } } },
      })
    : await prisma.payment.findUnique({
        where: { stripeSessionId: session.id },
        include: { course: { select: { id: true, title: true } } },
      });

  if (!paymentRecord) {
    console.warn(`[Stripe] Paid checkout session ${session.id} has no matching local payment row.`);
    return null;
  }

  if (!paymentRecord.userId || !paymentRecord.courseId) {
    console.warn(`[Stripe] Payment ${paymentRecord.id} missing userId or courseId metadata.`);
    return null;
  }

  const chargeDetails = await extractChargeDetailsFromSession(session);
  const customerId =
    typeof session.customer === 'string' ? session.customer : paymentRecord.stripeCustomerId;

  const result = await prisma.$transaction(async (tx) => {
    const claim = await tx.payment.updateMany({
      where: {
        id: paymentRecord.id,
        status: { not: 'COMPLETED' },
      },
      data: {
        status: 'COMPLETED',
        stripeSessionId: session.id,
        stripePaymentIntentId: chargeDetails.paymentIntentId,
        stripeCustomerId: customerId,
        paymentMethod: chargeDetails.paymentMethod,
        cardLast4: chargeDetails.cardLast4,
        receiptUrl: chargeDetails.receiptUrl,
        paidAt: new Date(),
        failureReason: null,
      },
    });

    const latestPayment = await tx.payment.findUnique({
      where: { id: paymentRecord.id },
      include: { course: { select: { id: true, title: true } } },
    });

    if (claim.count === 0) {
      const existingEnrollment = await tx.enrollment.findUnique({
        where: {
          userId_courseId: {
            userId: paymentRecord.userId!,
            courseId: paymentRecord.courseId!,
          },
        },
      });
      return {
        payment: latestPayment,
        enrollment: existingEnrollment,
        newlyCompleted: false,
      };
    }

    const enrollment = await activateEnrollmentForPayment(
      tx,
      paymentRecord.userId!,
      paymentRecord.courseId!
    );

    if (paymentRecord.couponId) {
      await recordCouponRedemption(
        tx,
        paymentRecord.couponId,
        paymentRecord.userId!,
        paymentRecord.id
      );
    }

    return {
      payment: latestPayment,
      enrollment,
      newlyCompleted: true,
    };
  });

  if (result.newlyCompleted && result.payment) {
    sendCoursePurchaseReceiptEmail({
      email: result.payment.email,
      name: result.payment.candidateName,
      transactionId: result.payment.transactionRef,
      amount: result.payment.amount,
      courseTitle: result.payment.course?.title || result.payment.tier,
      date: formatDateEnGb(result.payment.paidAt || new Date()),
      couponCode: result.payment.couponCode,
      discountPercent: result.payment.discountPercent,
      receiptUrl: result.payment.receiptUrl,
    }).catch((err) => {
      console.warn('⚠️ Failed to dispatch Stripe payment receipt email:', err);
    });
  }

  return result;
}

/**
 * Public: Report whether live/test Stripe checkout is enabled or in pre-launch mode
 */
export async function getPaymentConfig(_req: Request, res: Response): Promise<void> {
  sendSuccess(res, getPaymentModeStatus());
}

/**
 * Protected: Create a Stripe Checkout Session (or instant 100% coupon unlock) for an authenticated student
 */
export async function createCheckoutSessionHandler(req: Request, res: Response): Promise<void> {
  try {
    const authUser = (req as any).user;
    if (!authUser?.userId) {
      sendError(res, 'Authentication required to complete enrollment.', 401);
      return;
    }

    const modeStatus = getPaymentModeStatus();
    if (!modeStatus.paymentsEnabled) {
      sendError(res, 'Online course payments are not open yet (Launching in January 2027).', 503);
      return;
    }

    const parsed = checkoutSessionSchema.safeParse(req.body);
    if (!parsed.success) {
      sendError(res, parsed.error.issues.map((i) => i.message).join(', '), 400);
      return;
    }

    const { courseId, couponCode } = parsed.data;

    const course = await prisma.course.findUnique({
      where: { id: courseId },
    });

    if (!course || course.status !== 'PUBLISHED') {
      sendError(res, 'The requested course is not available for enrollment.', 404);
      return;
    }

    const existingEnrollment = await prisma.enrollment.findUnique({
      where: {
        userId_courseId: {
          userId: authUser.userId,
          courseId: course.id,
        },
      },
    });

    if (existingEnrollment && existingEnrollment.status === 'ACTIVE') {
      sendError(res, 'You are already enrolled in this course.', 400);
      return;
    }

    const userRecord = await prisma.user.findUnique({
      where: { id: authUser.userId },
      select: {
        id: true,
        email: true,
        fullName: true,
        stripeCustomerId: true,
      },
    });

    if (!userRecord) {
      sendError(res, 'Student account not found.', 404);
      return;
    }

    const currency = (course.currency || 'GBP').toUpperCase();
    const originalAmountMinor = toMinorUnits(Number(course.fee), currency);
    let discountAmountMinor = 0;
    let finalAmountMinor = originalAmountMinor;
    let appliedCouponId: string | null = null;
    let appliedCouponCode: string | null = null;
    let appliedDiscountPercent: number | null = null;

    if (couponCode && couponCode.trim()) {
      const couponEval = await validateCouponForUser({
        code: couponCode,
        courseId: course.id,
        userId: userRecord.id,
      });

      if (!couponEval.valid) {
        sendError(res, couponEval.error || 'Invalid coupon code.', 400);
        return;
      }

      discountAmountMinor = couponEval.discountAmountMinor || 0;
      finalAmountMinor = couponEval.finalAmountMinor ?? originalAmountMinor;
      appliedCouponId = couponEval.couponId || null;
      appliedCouponCode = couponEval.code || null;
      appliedDiscountPercent = couponEval.discountPercent ?? null;
    }

    const formattedFinalAmount = formatMoney(finalAmountMinor, currency);
    const txnRef = generateTransactionRef(finalAmountMinor === 0 ? 'VA-CPN' : 'VA-STR');

    // 100% Discount Coupon -> Server-verified direct grant without charging £0.00 on Stripe
    if (finalAmountMinor === 0 && appliedCouponId && appliedCouponCode) {
      const unlockResult = await prisma.$transaction(async (tx) => {
        const payment = await tx.payment.create({
          data: {
            transactionRef: txnRef,
            userId: userRecord.id,
            courseId: course.id,
            candidateName: userRecord.fullName,
            email: userRecord.email,
            tier: `${course.title} (${formatMoney(originalAmountMinor, currency)})`,
            amount: formattedFinalAmount,
            currency,
            originalAmountMinor,
            discountAmountMinor,
            amountMinor: 0,
            paymentMethod: `100% Coupon (${appliedCouponCode})`,
            cardLast4: null,
            status: 'COMPLETED',
            couponId: appliedCouponId,
            couponCode: appliedCouponCode,
            discountPercent: appliedDiscountPercent,
            paidAt: new Date(),
          },
        });

        const enrollment = await activateEnrollmentForPayment(tx, userRecord.id, course.id);
        await recordCouponRedemption(tx, appliedCouponId!, userRecord.id, payment.id);
        return { payment, enrollment };
      });

      sendCoursePurchaseReceiptEmail({
        email: userRecord.email,
        name: userRecord.fullName,
        transactionId: txnRef,
        amount: formattedFinalAmount,
        courseTitle: course.title,
        date: formatDateEnGb(),
        couponCode: appliedCouponCode,
        discountPercent: appliedDiscountPercent,
      }).catch((err) => {
        console.warn('⚠️ Failed to dispatch free-coupon enrollment receipt email:', err);
      });

      sendSuccess(
        res,
        {
          freeUnlock: true,
          payment: unlockResult.payment,
          enrollment: unlockResult.enrollment,
        },
        'Course unlocked with 100% discount coupon!',
        201
      );
      return;
    }

    // Standard Paid Stripe Checkout Session
    const stripeCustomerId = await getOrCreateStripeCustomer({
      userId: userRecord.id,
      email: userRecord.email,
      fullName: userRecord.fullName,
      existingCustomerId: userRecord.stripeCustomerId,
    });

    const pendingPayment = await prisma.payment.create({
      data: {
        transactionRef: txnRef,
        userId: userRecord.id,
        courseId: course.id,
        candidateName: userRecord.fullName,
        email: userRecord.email,
        tier: `${course.title} (${formatMoney(originalAmountMinor, currency)})`,
        amount: formattedFinalAmount,
        currency,
        originalAmountMinor,
        discountAmountMinor,
        amountMinor: finalAmountMinor,
        paymentMethod: 'Stripe Checkout',
        cardLast4: null,
        status: 'PENDING',
        stripeCustomerId,
        couponId: appliedCouponId,
        couponCode: appliedCouponCode,
        discountPercent: appliedDiscountPercent,
      },
    });

    try {
      const session = await createCourseCheckoutSession({
        paymentId: pendingPayment.id,
        userId: userRecord.id,
        courseId: course.id,
        courseTitle: course.title,
        courseDescription: course.shortDescription || course.description,
        currency,
        finalAmountMinor,
        customerId: stripeCustomerId,
        couponId: appliedCouponId,
        couponCode: appliedCouponCode,
        discountPercent: appliedDiscountPercent,
      });

      await prisma.payment.update({
        where: { id: pendingPayment.id },
        data: { stripeSessionId: session.id },
      });

      sendSuccess(res, {
        freeUnlock: false,
        checkoutUrl: session.url,
        sessionId: session.id,
        paymentId: pendingPayment.id,
      });
    } catch (stripeErr: any) {
      await prisma.payment.update({
        where: { id: pendingPayment.id },
        data: {
          status: 'FAILED',
          failureReason: stripeErr?.message || 'Failed to initialize Stripe Checkout session.',
        },
      });
      throw stripeErr;
    }
  } catch (error: any) {
    console.error('Error creating Stripe Checkout session:', error);
    sendError(res, error.message || 'Unable to initialize Stripe Checkout.', 500);
  }
}

/**
 * Protected: Verify a returned Stripe Checkout session and ensure immediate fulfillment
 */
export async function verifyCheckoutSessionHandler(req: Request, res: Response): Promise<void> {
  try {
    const authUser = (req as any).user;
    const sessionId = String(req.params.sessionId || '').trim();
    if (!sessionId) {
      sendError(res, 'Stripe session ID is required.', 400);
      return;
    }

    const session = await retrieveCheckoutSession(sessionId);
    const paymentIdHint = session.metadata?.paymentId || session.client_reference_id;

    const payment = paymentIdHint
      ? await prisma.payment.findUnique({
          where: { id: paymentIdHint },
          include: { course: { select: { id: true, title: true } } },
        })
      : await prisma.payment.findUnique({
          where: { stripeSessionId: session.id },
          include: { course: { select: { id: true, title: true } } },
        });

    if (!payment) {
      sendError(res, 'Payment record for this checkout session was not found.', 404);
      return;
    }

    if (payment.userId !== authUser?.userId && authUser?.role !== 'ADMIN') {
      sendError(res, 'Forbidden: you do not have permission to verify this payment session.', 403);
      return;
    }

    if (session.payment_status === 'paid') {
      const fulfilled = await fulfillPaidCheckoutSession(session);
      sendSuccess(res, {
        status: 'COMPLETED',
        payment: fulfilled?.payment || payment,
        enrollment: fulfilled?.enrollment || null,
      });
      return;
    }

    if (session.status === 'expired' && payment.status === 'PENDING') {
      const failed = await prisma.payment.update({
        where: { id: payment.id },
        data: {
          status: 'FAILED',
          failureReason: 'Stripe Checkout session expired before payment completion.',
        },
      });
      sendSuccess(res, { status: 'FAILED', payment: failed, enrollment: null });
      return;
    }

    sendSuccess(res, {
      status: payment.status,
      payment,
      enrollment: null,
    });
  } catch (error: any) {
    console.error('Error verifying Stripe checkout session:', error);
    sendError(res, error.message || 'Failed to verify Stripe payment status.', 500);
  }
}

/**
 * Stripe Webhook Handler (must be mounted with express.raw({ type: 'application/json' }))
 */
export async function handleStripeWebhook(req: Request, res: Response): Promise<void> {
  const sig = req.headers['stripe-signature'];
  if (!sig || typeof sig !== 'string') {
    res.status(400).json({ success: false, message: 'Missing stripe-signature header.' });
    return;
  }

  if (!Buffer.isBuffer(req.body)) {
    res.status(400).json({ success: false, message: 'Webhook requires raw request body.' });
    return;
  }

  let event: Stripe.Event;
  try {
    event = constructWebhookEvent(req.body, sig);
  } catch (err: any) {
    console.error('❌ [Stripe Webhook] Signature verification failed:', err.message);
    res.status(400).json({ success: false, message: `Webhook Error: ${err.message}` });
    return;
  }

  try {
    switch (event.type) {
      case 'checkout.session.completed':
      case 'checkout.session.async_payment_succeeded': {
        const session = event.data.object as Stripe.Checkout.Session;
        if (session.payment_status === 'paid') {
          await fulfillPaidCheckoutSession(session);
        }
        break;
      }

      case 'checkout.session.expired':
      case 'checkout.session.async_payment_failed': {
        const session = event.data.object as Stripe.Checkout.Session;
        const reason =
          event.type === 'checkout.session.expired'
            ? 'Checkout session expired.'
            : 'Asynchronous payment failed.';
        await prisma.payment.updateMany({
          where: {
            OR: [
              { stripeSessionId: session.id },
              ...(session.metadata?.paymentId ? [{ id: session.metadata.paymentId }] : []),
            ],
            status: 'PENDING',
          },
          data: {
            status: 'FAILED',
            failureReason: reason,
          },
        });
        break;
      }

      case 'payment_intent.payment_failed': {
        const pi = event.data.object as Stripe.PaymentIntent;
        const reason = pi.last_payment_error?.message || 'Payment authorization failed.';
        await prisma.payment.updateMany({
          where: {
            OR: [
              { stripePaymentIntentId: pi.id },
              ...(pi.metadata?.paymentId ? [{ id: pi.metadata.paymentId }] : []),
            ],
            status: 'PENDING',
          },
          data: {
            status: 'FAILED',
            stripePaymentIntentId: pi.id,
            failureReason: reason,
          },
        });
        break;
      }

      case 'charge.refunded': {
        // Non-refundable course policy: update financial ledger if manually refunded in Stripe Dashboard,
        // leaving enrollment access intact unless changed manually by an administrator.
        const charge = event.data.object as Stripe.Charge;
        const piId =
          typeof charge.payment_intent === 'string'
            ? charge.payment_intent
            : charge.payment_intent?.id;
        if (piId && charge.refunded) {
          await prisma.payment.updateMany({
            where: {
              stripePaymentIntentId: piId,
              status: 'COMPLETED',
            },
            data: {
              status: 'REFUNDED',
            },
          });
        }
        break;
      }

      default:
        break;
    }

    res.status(200).json({ received: true });
  } catch (error: any) {
    console.error(`❌ [Stripe Webhook] Failed handling ${event.type}:`, error);
    res.status(500).json({ success: false, message: 'Webhook handler error.' });
  }
}

/**
 * Legacy Dummy Endpoints — explicitly disabled for payment security
 */
export async function completeRegistrationAndPayment(_req: Request, res: Response): Promise<void> {
  sendError(
    res,
    'Legacy registration payment is retired. Register via OTP verification and pay inside Student Portal.',
    410
  );
}

export async function purchaseCourseForExistingUser(_req: Request, res: Response): Promise<void> {
  sendError(
    res,
    'Direct mock purchases are disabled. Please initiate checkout via /api/payments/checkout-session.',
    410
  );
}

export async function getAdminPayments(_req: Request, res: Response): Promise<void> {
  try {
    const payments = await prisma.payment.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            fullName: true,
            role: true,
          },
        },
        course: {
          select: {
            id: true,
            title: true,
          },
        },
      },
    });

    const sumAmount = (rows: typeof payments) =>
      rows.reduce((acc, p) => {
        if (typeof p.amountMinor === 'number') {
          return acc + p.amountMinor / 100;
        }
        const numericVal = parseFloat(p.amount.replace(/[^0-9.]/g, '')) || 0;
        return acc + numericVal;
      }, 0);

    const completedPayments = payments.filter((p) => p.status === 'COMPLETED');
    const pendingPayments = payments.filter((p) => p.status === 'PENDING');
    const failedPayments = payments.filter((p) => p.status === 'FAILED');
    const refundedPayments = payments.filter((p) => p.status === 'REFUNDED');

    const totalRevenue = `£${sumAmount(completedPayments).toLocaleString('en-GB', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
    const pendingAmount = `£${sumAmount(pendingPayments).toLocaleString('en-GB', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;

    sendSuccess(res, {
      payments,
      totalRevenue,
      pendingAmount,
      completedCount: completedPayments.length,
      pendingCount: pendingPayments.length,
      failedCount: failedPayments.length,
      refundedCount: refundedPayments.length,
      totalCount: payments.length,
    });
  } catch (error: any) {
    console.error('Error fetching admin payments:', error);
    sendError(res, error.message || 'Failed to fetch payments.', 500);
  }
}

export async function getPaymentReceipt(req: Request, res: Response): Promise<void> {
  const transactionRef = String(req.params.transactionRef);

  try {
    const payment = await prisma.payment.findUnique({
      where: { transactionRef },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            fullName: true,
          },
        },
      },
    });

    if (!payment) {
      sendError(res, 'Payment transaction not found.', 404);
      return;
    }

    sendSuccess(res, payment);
  } catch (error: any) {
    console.error('Error fetching payment receipt:', error);
    sendError(res, error.message || 'Failed to fetch receipt.', 500);
  }
}
