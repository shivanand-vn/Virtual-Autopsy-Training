/**
 * Stripe Payment & Coupon Service Verification Tests
 * Run: npx tsx tests/payment.test.ts
 */

import Stripe from 'stripe';

let passed = 0;
let failed = 0;
const failures: string[] = [];

function assert(condition: boolean, message: string) {
  if (condition) {
    passed++;
    console.log(`  ✅ ${message}`);
  } else {
    failed++;
    failures.push(message);
    console.log(`  ❌ ${message}`);
  }
}

async function runTests() {
  process.env.NODE_ENV = 'test';
  process.env.STRIPE_SECRET_KEY = 'sk_test_51MockTestKeyForUnitTestsOnly000000000';
  process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test_secret_for_hmac_verification_only';
  process.env.PAYMENTS_ENABLED = 'true';

  const { createApp } = await import('../src/app.js');
  const {
    evaluateCouponDiscount,
    getCouponLifecycleStatus,
    normalizeCouponCode,
  } = await import('../src/services/coupon.service.js');
  const { toMinorUnits, formatMoney, getPaymentModeStatus } = await import(
    '../src/services/stripe.service.js'
  );

  console.log('\n💳 Stripe Payment & Coupon Unit/Integration Tests\n');

  // 1. Currency & Mode Helpers
  console.log('--- Currency & Mode Helpers ---');
  assert(toMinorUnits(750, 'GBP') === 75000, 'Converts £750.00 to 75000 pence');
  assert(formatMoney(60000, 'GBP') === '£600.00', 'Formats 60000 pence as £600.00');
  assert(toMinorUnits(1000, 'JPY') === 1000, 'Preserves zero-decimal currency amounts');
  assert(getPaymentModeStatus().mode === 'test', 'Detects sk_test_ key as Stripe test mode');
  assert(normalizeCouponCode('  fellow 20 ') === 'FELLOW20', 'Normalizes coupon codes cleanly');

  // 2. Coupon Validation & Discount Math
  console.log('\n--- Coupon Validation & Discount Calculation ---');
  const now = new Date('2026-12-24T12:00:00.000Z');
  const baseCoupon = {
    id: 'cpn-1',
    code: 'FELLOW20',
    description: '20% Fellowship Discount',
    discountPercent: 20,
    isActive: true,
    validFrom: new Date('2026-12-01T00:00:00.000Z'),
    validUntil: new Date('2027-02-01T00:00:00.000Z'),
    maxUses: 10,
    usedCount: 2,
    singleUsePerUser: true,
    courseId: null,
  };

  {
    const res = evaluateCouponDiscount({
      coupon: baseCoupon,
      courseId: 'course-1',
      courseFee: 750,
      currency: 'GBP',
      userAlreadyRedeemed: false,
      now,
    });
    assert(res.valid === true, 'Valid 20% coupon passes');
    assert(res.originalAmountMinor === 75000, 'Original fee is 75000 pence');
    assert(res.discountAmountMinor === 15000, '20% discount is 15000 pence');
    assert(res.finalAmountMinor === 60000, 'Final payable is 60000 pence (£600.00)');
    assert(res.finalFormatted === '£600.00', 'Formatted final price matches £600.00');
    assert(res.isFreeUnlock === false, 'Partial discount is not free unlock');
  }

  {
    const freeCoupon = { ...baseCoupon, code: 'FULL100', discountPercent: 100 };
    const res = evaluateCouponDiscount({
      coupon: freeCoupon,
      courseId: 'course-1',
      courseFee: 750,
      currency: 'GBP',
      userAlreadyRedeemed: false,
      now,
    });
    assert(res.valid === true, '100% coupon passes');
    assert(res.finalAmountMinor === 0 && res.isFreeUnlock === true, '100% coupon marks isFreeUnlock true');
  }

  {
    const paused = { ...baseCoupon, isActive: false };
    assert(getCouponLifecycleStatus(paused, now) === 'PAUSED', 'Paused status detected');
    const res = evaluateCouponDiscount({
      coupon: paused,
      courseId: 'course-1',
      courseFee: 750,
      currency: 'GBP',
      userAlreadyRedeemed: false,
      now,
    });
    assert(!res.valid, 'Paused coupon is rejected');
  }

  {
    const future = { ...baseCoupon, validFrom: new Date('2027-01-01T00:00:00.000Z') };
    assert(getCouponLifecycleStatus(future, now) === 'SCHEDULED', 'Scheduled status detected');
    const res = evaluateCouponDiscount({
      coupon: future,
      courseId: 'course-1',
      courseFee: 750,
      currency: 'GBP',
      userAlreadyRedeemed: false,
      now,
    });
    assert(!res.valid, 'Future coupon rejected before validFrom');
  }

  {
    const expired = { ...baseCoupon, validUntil: new Date('2026-12-20T00:00:00.000Z') };
    assert(getCouponLifecycleStatus(expired, now) === 'EXPIRED', 'Expired status detected');
    const res = evaluateCouponDiscount({
      coupon: expired,
      courseId: 'course-1',
      courseFee: 750,
      currency: 'GBP',
      userAlreadyRedeemed: false,
      now,
    });
    assert(!res.valid, 'Expired coupon rejected after validUntil');
  }

  {
    const scoped = { ...baseCoupon, courseId: 'course-2' };
    const res = evaluateCouponDiscount({
      coupon: scoped,
      courseId: 'course-1',
      courseFee: 750,
      currency: 'GBP',
      userAlreadyRedeemed: false,
      now,
    });
    assert(!res.valid, 'Course-specific coupon rejected for different course');
  }

  {
    const depleted = { ...baseCoupon, maxUses: 2, usedCount: 2 };
    assert(getCouponLifecycleStatus(depleted, now) === 'DEPLETED', 'Depleted status detected');
    const res = evaluateCouponDiscount({
      coupon: depleted,
      courseId: 'course-1',
      courseFee: 750,
      currency: 'GBP',
      userAlreadyRedeemed: false,
      now,
    });
    assert(!res.valid, 'Depleted coupon rejected');
  }

  {
    const res = evaluateCouponDiscount({
      coupon: baseCoupon,
      courseId: 'course-1',
      courseFee: 750,
      currency: 'GBP',
      userAlreadyRedeemed: true,
      now,
    });
    assert(!res.valid, 'Single-use-per-student coupon blocks duplicate redemption');
  }

  {
    const tooTiny = { ...baseCoupon, discountPercent: 99 };
    const res = evaluateCouponDiscount({
      coupon: tooTiny,
      courseId: 'course-1',
      courseFee: 10,
      currency: 'GBP',
      userAlreadyRedeemed: false,
      now,
    });
    assert(!res.valid, 'Rejects non-zero balance below Stripe minimum charge (£0.30 GBP)');
  }

  // 3. HTTP Route & Raw Webhook Signature Verification
  console.log('\n--- Express App Webhook & Payment Routes ---');
  const app = createApp();
  const server = app.listen(0);

  try {
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 5098;
    const baseUrl = `http://127.0.0.1:${port}`;

    const cfgRes = await fetch(`${baseUrl}/api/payments/config`);
    const cfgJson: any = await cfgRes.json();
    assert(
      cfgRes.status === 200 && cfgJson?.data?.paymentsEnabled === true && cfgJson?.data?.mode === 'test',
      'GET /api/payments/config returns live test mode status'
    );

    const legacyRes = await fetch(`${baseUrl}/api/payments/complete-registration`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert(legacyRes.status === 410, 'Retired /api/payments/complete-registration returns 410 Gone');

    const unauthReceipt = await fetch(`${baseUrl}/api/payments/receipt/VA-STR-TEST`);
    assert(unauthReceipt.status === 401, 'GET /api/payments/receipt/:ref requires authentication');

    const unauthMyReceipts = await fetch(`${baseUrl}/api/payments/my-receipts`);
    assert(unauthMyReceipts.status === 401, 'GET /api/payments/my-receipts requires authentication');

    const badWebhook = await fetch(`${baseUrl}/api/payments/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'checkout.session.completed' }),
    });
    assert(badWebhook.status === 400, 'Webhook without stripe-signature returns 400');

    const invalidSigWebhook = await fetch(`${baseUrl}/api/payments/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'stripe-signature': 't=123,v1=deadbeef',
      },
      body: JSON.stringify({ id: 'evt_test_1', type: 'payment_intent.created' }),
    });
    assert(invalidSigWebhook.status === 400, 'Webhook with invalid signature returns 400');

    const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);
    const payload = JSON.stringify({
      id: 'evt_test_signed_ok',
      object: 'event',
      type: 'payment_intent.created',
      data: { object: { id: 'pi_test_123' } },
    });
    const validHeader = stripe.webhooks.generateTestHeaderString({
      payload,
      secret: process.env.STRIPE_WEBHOOK_SECRET!,
    });

    const signedWebhook = await fetch(`${baseUrl}/api/payments/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'stripe-signature': validHeader,
      },
      body: payload,
    });
    const signedJson: any = await signedWebhook.json();
    assert(
      signedWebhook.status === 200 && signedJson?.received === true,
      'Valid HMAC-signed Stripe webhook passes raw-body verification with 200'
    );
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  console.log('\n' + '='.repeat(50));
  console.log(`  Results: ${passed} passed, ${failed} failed, ${passed + failed} total`);
  if (failures.length > 0) {
    console.log('\n  Failures:');
    failures.forEach((f) => console.log(`    - ${f}`));
  }
  console.log('='.repeat(50) + '\n');

  process.exit(failed > 0 ? 1 : 0);
}

runTests().catch((err) => {
  console.error('Payment test runner error:', err);
  process.exit(1);
});
