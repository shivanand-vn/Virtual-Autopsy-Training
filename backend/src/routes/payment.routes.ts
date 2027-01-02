import { Router } from 'express';
import {
  completeRegistrationAndPayment,
  createCheckoutSessionHandler,
  getAdminPayments,
  getMyPaymentReceipts,
  getPaymentConfig,
  getPaymentReceipt,
  purchaseCourseForExistingUser,
  verifyCheckoutSessionHandler,
} from '../controllers/payment.controller.js';
import {
  createAdminCoupon,
  deleteAdminCoupon,
  getAdminCoupons,
  updateAdminCoupon,
  validateCouponPreview,
} from '../controllers/coupon.controller.js';
import { requireAuth, requireRole } from '../middlewares/auth.middleware.js';

const router = Router();

// Public: Payment availability & launch/test/live status
router.get('/config', getPaymentConfig);

// Protected: List all receipts belonging to the authenticated student
router.get('/my-receipts', requireAuth, getMyPaymentReceipts);

// Protected: View single receipt details by transaction reference (owner or admin)
router.get('/receipt/:transactionRef', requireAuth, getPaymentReceipt);

// Protected: Coupon validation & Stripe Checkout session flow
router.post('/validate-coupon', requireAuth, validateCouponPreview);
router.post('/checkout-session', requireAuth, createCheckoutSessionHandler);
router.get('/verify-session/:sessionId', requireAuth, verifyCheckoutSessionHandler);

// Retired dummy payment endpoints (return 410 Gone)
router.post('/complete-registration', completeRegistrationAndPayment);
router.post('/purchase-course', requireAuth, purchaseCourseForExistingUser);

// Protected Admin: Financial ledger & Discount Coupon CRUD
router.get('/admin', requireAuth, requireRole('ADMIN'), getAdminPayments);
router.get('/', requireAuth, requireRole('ADMIN'), getAdminPayments);
router.get('/admin/coupons', requireAuth, requireRole('ADMIN'), getAdminCoupons);
router.post('/admin/coupons', requireAuth, requireRole('ADMIN'), createAdminCoupon);
router.patch('/admin/coupons/:id', requireAuth, requireRole('ADMIN'), updateAdminCoupon);
router.delete('/admin/coupons/:id', requireAuth, requireRole('ADMIN'), deleteAdminCoupon);

export default router;
