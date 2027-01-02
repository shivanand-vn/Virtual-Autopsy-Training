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
 * Minimizes sequential DB round-trips using atomic conditional claim + batched $transaction.
 */
async function fulfillPaidCheckoutSession(
  session: Stripe.Checkout.Session,
  prefetchedPayment?: any,
  prefetchedFirstModule?: { id: string } | null
) {
  const paymentIdHint = session.metadata?.paymentId || session.client_reference_id;

  const paymentRecord =
    prefetchedPayment ||
    (paymentIdHint
      ? await prisma.payment.findUnique({
          where: { id: paymentIdHint },
          include: {
            course: { select: { id: true, title: true, duration: true } },
            user: {
              select: {
                fullName: true,
                email: true,
                title: true,
                organization: true,
                stripeCustomerId: true,
              },
            },
          },
        })
      : await prisma.payment.findUnique({
          where: { stripeSessionId: session.id },
          include: {
            course: { select: { id: true, title: true, duration: true } },
            user: {
              select: {
                fullName: true,
                email: true,
                title: true,
                organization: true,
                stripeCustomerId: true,
              },
            },
          },
        }));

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
  const completedAt = new Date();

  const claim = await prisma.payment.updateMany({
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
      paidAt: completedAt,
      failureReason: null,
    },
  });

  if (claim.count === 0) {
    const [latestPayment, existingEnrollment] = await Promise.all([
      prisma.payment.findUnique({
        where: { id: paymentRecord.id },
        include: {
          course: { select: { id: true, title: true, duration: true } },
          user: { select: { fullName: true, email: true, title: true, organization: true } },
        },
      }),
      prisma.enrollment.findUnique({
        where: {
          userId_courseId: {
            userId: paymentRecord.userId!,
            courseId: paymentRecord.courseId!,
          },
        },
      }),
    ]);
    return {
      payment: latestPayment,
      enrollment: existingEnrollment,
      newlyCompleted: false,
    };
  }

  const firstModule =
    prefetchedFirstModule !== undefined
      ? prefetchedFirstModule
      : await prisma.module.findFirst({
          where: { courseId: paymentRecord.courseId! },
          orderBy: { order: 'asc' },
          select: { id: true },
        });

  const batchOps: Array<any> = [
    prisma.enrollment.upsert({
      where: {
        userId_courseId: {
          userId: paymentRecord.userId!,
          courseId: paymentRecord.courseId!,
        },
      },
      update: { status: 'ACTIVE' },
      create: {
        userId: paymentRecord.userId!,
        courseId: paymentRecord.courseId!,
        status: 'ACTIVE',
      },
    }),
  ];

  if (firstModule) {
    batchOps.push(
      prisma.courseProgress.upsert({
        where: {
          userId_moduleId: {
            userId: paymentRecord.userId!,
            moduleId: firstModule.id,
          },
        },
        update: {},
        create: {
          userId: paymentRecord.userId!,
          moduleId: firstModule.id,
          isCompleted: false,
          lastVideoTimestamp: 0,
        },
      })
    );
  }

  if (paymentRecord.couponId) {
    batchOps.push(
      prisma.couponRedemption.upsert({
        where: { paymentId: paymentRecord.id },
        update: {},
        create: {
          couponId: paymentRecord.couponId,
          userId: paymentRecord.userId!,
          paymentId: paymentRecord.id,
        },
      }),
      prisma.coupon.update({
        where: { id: paymentRecord.couponId },
        data: { usedCount: { increment: 1 } },
      })
    );
  }

  const batchResults = await prisma.$transaction(batchOps);
  const enrollment = batchResults[0];

  const updatedPayment = {
    ...paymentRecord,
    status: 'COMPLETED',
    stripeSessionId: session.id,
    stripePaymentIntentId: chargeDetails.paymentIntentId,
    stripeCustomerId: customerId,
    paymentMethod: chargeDetails.paymentMethod,
    cardLast4: chargeDetails.cardLast4,
    receiptUrl: chargeDetails.receiptUrl,
    paidAt: completedAt,
    failureReason: null,
  };

  if (customerId && customerId !== paymentRecord.user?.stripeCustomerId) {
    prisma.user
      .update({
        where: { id: paymentRecord.userId },
        data: { stripeCustomerId: customerId },
      })
      .catch(() => {});
  }

  sendCoursePurchaseReceiptEmail({
    email: updatedPayment.email,
    name: updatedPayment.candidateName,
    transactionId: updatedPayment.transactionRef,
    amount: updatedPayment.amount,
    courseTitle: updatedPayment.course?.title || updatedPayment.tier,
    date: formatDateEnGb(updatedPayment.paidAt || completedAt),
    couponCode: updatedPayment.couponCode,
    discountPercent: updatedPayment.discountPercent,
    receiptUrl: updatedPayment.receiptUrl,
  }).catch((err) => {
    console.warn('⚠️ Failed to dispatch Stripe payment receipt email:', err);
  });

  return {
    payment: updatedPayment,
    enrollment,
    newlyCompleted: true,
  };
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

    // Run independent DB lookups concurrently to minimize checkout initialization latency
    const [course, existingEnrollment, userRecord] = await Promise.all([
      prisma.course.findUnique({
        where: { id: courseId },
      }),
      prisma.enrollment.findUnique({
        where: {
          userId_courseId: {
            userId: authUser.userId,
            courseId,
          },
        },
      }),
      prisma.user.findUnique({
        where: { id: authUser.userId },
        select: {
          id: true,
          email: true,
          fullName: true,
          stripeCustomerId: true,
        },
      }),
    ]);

    if (!course || course.status !== 'PUBLISHED') {
      sendError(res, 'The requested course is not available for enrollment.', 404);
      return;
    }

    if (existingEnrollment && existingEnrollment.status === 'ACTIVE') {
      sendError(res, 'You are already enrolled in this course.', 400);
      return;
    }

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

    // Standard Paid Stripe Checkout Session — pre-generate paymentId so we skip redundant customer retrieve & payment update round-trips
    const pregeneratedPaymentId = crypto.randomUUID();
    const session = await createCourseCheckoutSession({
      paymentId: pregeneratedPaymentId,
      userId: userRecord.id,
      courseId: course.id,
      courseTitle: course.title,
      courseDescription: course.shortDescription || course.description,
      currency,
      finalAmountMinor,
      customerId: userRecord.stripeCustomerId,
      customerEmail: userRecord.email,
      couponId: appliedCouponId,
      couponCode: appliedCouponCode,
      discountPercent: appliedDiscountPercent,
    });

    try {
      await prisma.payment.create({
        data: {
          id: pregeneratedPaymentId,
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
          stripeSessionId: session.id,
          stripeCustomerId:
            typeof session.customer === 'string' ? session.customer : userRecord.stripeCustomerId,
          couponId: appliedCouponId,
          couponCode: appliedCouponCode,
          discountPercent: appliedDiscountPercent,
        },
      });
    } catch (dbErr) {
      getStripeClient()
        .checkout.sessions.expire(session.id)
        .catch(() => {});
      throw dbErr;
    }

    sendSuccess(res, {
      freeUnlock: false,
      checkoutUrl: session.url,
      sessionId: session.id,
      paymentId: pregeneratedPaymentId,
    });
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
    const courseIdHint = typeof req.query.courseId === 'string' ? req.query.courseId.trim() : '';
    if (!sessionId) {
      sendError(res, 'Stripe session ID is required.', 400);
      return;
    }

    const receiptInclude = {
      course: { select: { id: true, title: true, duration: true } },
      user: {
        select: {
          fullName: true,
          email: true,
          title: true,
          organization: true,
          stripeCustomerId: true,
        },
      },
    } as const;

    // Fetch Stripe session, local payment record, and first module concurrently
    const [session, bySession, prefetchedFirstModule] = await Promise.all([
      retrieveCheckoutSession(sessionId),
      prisma.payment.findUnique({
        where: { stripeSessionId: sessionId },
        include: receiptInclude,
      }),
      courseIdHint
        ? prisma.module.findFirst({
            where: { courseId: courseIdHint },
            orderBy: { order: 'asc' },
            select: { id: true },
          })
        : Promise.resolve(undefined),
    ]);

    const paymentIdHint = session.metadata?.paymentId || session.client_reference_id;
    const payment =
      bySession ||
      (paymentIdHint
        ? await prisma.payment.findUnique({
            where: { id: paymentIdHint },
            include: receiptInclude,
          })
        : null);

    if (!payment) {
      sendError(res, 'Payment record for this checkout session was not found.', 404);
      return;
    }

    if (payment.userId !== authUser?.userId && authUser?.role !== 'ADMIN') {
      sendError(res, 'Forbidden: you do not have permission to verify this payment session.', 403);
      return;
    }

    if (payment.status === 'COMPLETED') {
      sendSuccess(res, {
        status: 'COMPLETED',
        payment,
        enrollment: null,
      });
      return;
    }

    if (session.payment_status === 'paid') {
      const fulfilled = await fulfillPaidCheckoutSession(session, payment, prefetchedFirstModule);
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

const RECEIPT_PAYMENT_SELECT = {
  id: true,
  transactionRef: true,
  userId: true,
  courseId: true,
  candidateName: true,
  email: true,
  tier: true,
  amount: true,
  currency: true,
  originalAmountMinor: true,
  discountAmountMinor: true,
  amountMinor: true,
  paymentMethod: true,
  cardLast4: true,
  status: true,
  couponCode: true,
  discountPercent: true,
  paidAt: true,
  createdAt: true,
  course: {
    select: {
      id: true,
      title: true,
      duration: true,
      fee: true,
      currency: true,
    },
  },
  user: {
    select: {
      id: true,
      email: true,
      fullName: true,
      title: true,
      organization: true,
    },
  },
} as const;

export async function getMyPaymentReceipts(req: Request, res: Response): Promise<void> {
  try {
    const authUser = (req as any).user;
    if (!authUser?.userId) {
      sendError(res, 'Authentication required to view receipts.', 401);
      return;
    }

    const receipts = await prisma.payment.findMany({
      where: {
        userId: authUser.userId,
        status: { in: ['COMPLETED', 'REFUNDED'] },
      },
      orderBy: [{ paidAt: 'desc' }, { createdAt: 'desc' }],
      select: RECEIPT_PAYMENT_SELECT,
    });

    sendSuccess(res, { receipts });
  } catch (error: any) {
    console.error('Error fetching student receipts:', error);
    sendError(res, error.message || 'Failed to fetch payment receipts.', 500);
  }
}

export async function getPaymentReceipt(req: Request, res: Response): Promise<void> {
  const transactionRef = String(req.params.transactionRef || '').trim();

  try {
    const authUser = (req as any).user;
    if (!authUser?.userId) {
      sendError(res, 'Authentication required to view receipt.', 401);
      return;
    }

    const payment = await prisma.payment.findUnique({
      where: { transactionRef },
      select: RECEIPT_PAYMENT_SELECT,
    });

    if (!payment) {
      sendError(res, 'Payment transaction not found.', 404);
      return;
    }

    if (payment.userId !== authUser.userId && authUser.role !== 'ADMIN') {
      sendError(res, 'Forbidden: you do not have permission to view this receipt.', 403);
      return;
    }

    sendSuccess(res, payment);
  } catch (error: any) {
    console.error('Error fetching payment receipt:', error);
    sendError(res, error.message || 'Failed to fetch receipt.', 500);
  }
}
