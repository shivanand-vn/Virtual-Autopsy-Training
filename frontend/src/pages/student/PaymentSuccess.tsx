import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Loader2,
  Receipt,
  ShieldCheck,
} from 'lucide-react';
import { DashboardLayout } from '../../components/dashboard/DashboardLayout';
import {
  PaymentReceiptCard,
  type ReceiptPaymentData,
} from '../../components/payment/PaymentReceiptCard';
import { api } from '../../lib/api';
import { useCourse } from '../../context/CourseContext';

export const PaymentSuccessPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { refreshCourses, setActiveCourseId } = useCourse();

  const sessionId = searchParams.get('session_id') || '';
  const courseIdParam = searchParams.get('courseId') || '';

  const [loading, setLoading] = useState(Boolean(sessionId));
  const [error, setError] = useState<string | null>(
    sessionId ? null : 'Missing Stripe Checkout session identifier.'
  );
  const [payment, setPayment] = useState<ReceiptPaymentData | null>(null);
  const [status, setStatus] = useState<string>('PENDING');
  const [showReceiptModal, setShowReceiptModal] = useState(false);

  useEffect(() => {
    let active = true;
    let retryTimer: number | undefined;

    if (!sessionId) {
      return;
    }

    const verify = async (attempt = 0) => {
      try {
        const querySuffix = courseIdParam ? `?courseId=${encodeURIComponent(courseIdParam)}` : '';
        const res = await api.get<{
          status: string;
          payment?: ReceiptPaymentData;
        }>(`/payments/verify-session/${encodeURIComponent(sessionId)}${querySuffix}`);

        if (!active) return;

        const nextStatus = res.data?.status || 'PENDING';
        const verifiedPayment = res.data?.payment || null;
        setStatus(nextStatus);
        setPayment(verifiedPayment);

        if (nextStatus === 'COMPLETED') {
          const unlockedCourseId = verifiedPayment?.courseId || verifiedPayment?.course?.id || courseIdParam;
          if (unlockedCourseId) {
            setActiveCourseId(unlockedCourseId);
          }
          // Render payment confirmation immediately and sync course state in background
          setLoading(false);
          refreshCourses().catch(() => {});
          return;
        }

        if (nextStatus === 'FAILED') {
          setError('Payment did not complete. Your course enrollment remains locked.');
          setLoading(false);
          return;
        }

        if (attempt < 5) {
          retryTimer = window.setTimeout(() => {
            verify(attempt + 1);
          }, 800);
        } else {
          setLoading(false);
        }
      } catch (err: any) {
        if (!active) return;
        setError(err?.message || 'Unable to verify your Stripe checkout session.');
        setLoading(false);
      }
    };

    verify(0);

    return () => {
      active = false;
      if (retryTimer) window.clearTimeout(retryTimer);
    };
  }, [sessionId, courseIdParam, refreshCourses, setActiveCourseId]);

  const targetCourseId = payment?.courseId || payment?.course?.id || courseIdParam;

  return (
    <DashboardLayout headerSubtitle="PAYMENT CONFIRMATION">
      <div className={`max-w-2xl mx-auto py-8 ${showReceiptModal ? 'print:hidden' : ''}`}>
        {loading ? (
          <div className="bg-white rounded-3xl p-10 border border-slate-200 shadow-xs text-center space-y-4">
            <Loader2 className="w-10 h-10 animate-spin text-amber-500 mx-auto" />
            <h1 className="text-xl font-black text-[#0A192F]">Confirming Your Payment</h1>
            <p className="text-sm text-slate-600">
              Verifying payment clearance and activating your full curriculum access...
            </p>
          </div>
        ) : error ? (
          <div className="bg-white rounded-3xl p-8 sm:p-10 border border-rose-200 shadow-xs space-y-5 text-center">
            <div className="w-14 h-14 rounded-2xl bg-rose-50 border border-rose-200 flex items-center justify-center mx-auto">
              <AlertCircle className="w-7 h-7 text-rose-600" />
            </div>
            <div className="space-y-2">
              <h1 className="text-2xl font-black text-[#0A192F]">Payment Verification Issue</h1>
              <p className="text-sm text-slate-600">{error}</p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <Link
                to={targetCourseId ? `/payment/${targetCourseId}` : '/payment'}
                className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-[#0A192F] font-extrabold text-xs transition-colors"
              >
                Return to Course Checkout
              </Link>
              <Link
                to="/help-support"
                className="px-5 py-2.5 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 font-bold text-xs transition-colors"
              >
                Contact Support
              </Link>
            </div>
          </div>
        ) : status === 'COMPLETED' && payment ? (
          <div className="bg-white rounded-3xl overflow-hidden border border-slate-200 shadow-sm">
            <div className="bg-[#0A192F] px-8 py-8 text-center space-y-2">
              <div className="w-14 h-14 rounded-2xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center mx-auto mb-3">
                <CheckCircle2 className="w-8 h-8 text-emerald-400" />
              </div>
              <span className="inline-block text-[11px] font-extrabold uppercase tracking-wider text-amber-400">
                Enrollment Activated
              </span>
              <h1 className="text-2xl sm:text-3xl font-black text-white">
                Payment Successful
              </h1>
              <p className="text-xs sm:text-sm text-slate-300">
                All modules, clinical videos, discussions, and exams are now unlocked.
              </p>
            </div>

            <div className="p-6 sm:p-8 space-y-6">
              <div className="bg-slate-50 rounded-2xl border border-slate-200/80 p-5 space-y-3 text-xs">
                <div className="flex items-center justify-between gap-4">
                  <span className="text-slate-500 font-semibold">Course</span>
                  <span className="font-bold text-slate-900 text-right">
                    {payment.course?.title || payment.tier}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <span className="text-slate-500 font-semibold">Transaction Ref</span>
                  <span className="font-mono font-bold text-slate-900">{payment.transactionRef}</span>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <span className="text-slate-500 font-semibold">Payment Method</span>
                  <span className="font-semibold text-slate-800">{payment.paymentMethod}</span>
                </div>
                {payment.couponCode && (
                  <div className="flex items-center justify-between gap-4">
                    <span className="text-slate-500 font-semibold">Coupon Applied</span>
                    <span className="font-bold text-emerald-700">
                      {payment.couponCode} ({payment.discountPercent}% OFF)
                    </span>
                  </div>
                )}
                <div className="flex items-center justify-between gap-4 pt-2 border-t border-slate-200">
                  <span className="text-slate-700 font-bold">Total Paid</span>
                  <span className="text-base font-black font-mono text-amber-700">
                    {payment.amount} {payment.currency}
                  </span>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() =>
                    navigate(targetCourseId ? `/my-course?courseId=${targetCourseId}` : '/my-course')
                  }
                  className="flex-1 inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-2xl bg-gradient-to-r from-[#FDB813] to-[#F5A623] hover:from-[#F5A623] hover:to-[#E0951C] text-[#0A192F] font-black text-sm shadow-xs transition-all cursor-pointer"
                >
                  <span>Start Full Course</span>
                  <ArrowRight className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={() => setShowReceiptModal(true)}
                  className="inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-2xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 font-bold text-xs transition-colors cursor-pointer"
                >
                  <Receipt className="w-4 h-4 text-amber-600" />
                  <span>Receipt</span>
                </button>
              </div>

              <div className="flex items-center justify-center gap-2 text-[11px] text-slate-400">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                <span>A copy of your enrollment confirmation has been emailed to you.</span>
              </div>
            </div>
          </div>
        ) : (
          <div className="bg-white rounded-3xl p-8 border border-amber-200 text-center space-y-4">
            <h1 className="text-xl font-black text-[#0A192F]">Payment Processing</h1>
            <p className="text-sm text-slate-600">
              Your Stripe payment is still settling. Your course unlocks automatically as soon as clearance completes.
            </p>
            <Link
              to="/dashboard"
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#0A192F] text-white font-bold text-xs"
            >
              <span>Return to Dashboard</span>
            </Link>
          </div>
        )}
      </div>

      {/* In-App VAT Academy Receipt Modal */}
      {showReceiptModal && payment && (
        <div className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto print:static print:bg-white print:p-0">
          <div className="w-full max-w-3xl my-auto">
            <PaymentReceiptCard
              payment={payment}
              onClose={() => setShowReceiptModal(false)}
            />
          </div>
        </div>
      )}
    </DashboardLayout>
  );
};
