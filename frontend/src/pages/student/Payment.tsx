import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  CreditCard,
  Loader2,
  Lock,
  ShieldCheck,
  Tag,
  X,
} from 'lucide-react';
import { DashboardLayout } from '../../components/dashboard/DashboardLayout';
import { useCourse } from '../../context/CourseContext';
import { api } from '../../lib/api';

interface PaymentConfigResponse {
  paymentsEnabled: boolean;
  stripeConfigured: boolean;
  mode: 'launching' | 'test' | 'live';
}

interface AppliedCouponState {
  code: string;
  discountPercent: number;
  originalFormatted: string;
  discountFormatted: string;
  finalFormatted: string;
  isFreeUnlock: boolean;
}

export const PaymentPage: React.FC = () => {
  const { courseId } = useParams<{ courseId?: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { myCourses, availableCourses, courses, startStripeCheckout } = useCourse();

  const canceled = searchParams.get('canceled') === 'true';

  const selectableCourses = useMemo(() => {
    const merged = [...availableCourses, ...courses, ...myCourses];
    const seen = new Set<string>();
    return merged.filter((c) => {
      if (!c?.id || seen.has(c.id)) return false;
      seen.add(c.id);
      return c.status !== 'draft';
    });
  }, [availableCourses, courses, myCourses]);

  const [manualCourseId, setManualCourseId] = useState<string>('');
  const effectiveCourseId =
    courseId || manualCourseId || availableCourses[0]?.id || selectableCourses[0]?.id || '';
  const selectedCourse =
    selectableCourses.find((c) => c.id === effectiveCourseId) || selectableCourses[0] || null;

  const isAlreadyEnrolled = Boolean(
    selectedCourse && myCourses.some((mc) => mc.id === selectedCourse.id)
  );

  const [paymentConfig, setPaymentConfig] = useState<PaymentConfigResponse>({
    paymentsEnabled: false,
    stripeConfigured: false,
    mode: 'launching',
  });
  const [configLoading, setConfigLoading] = useState(true);

  // Coupon state
  const [couponInput, setCouponInput] = useState('');
  const [applyingCoupon, setApplyingCoupon] = useState(false);
  const [couponError, setCouponError] = useState<string | null>(null);
  const [appliedCoupon, setAppliedCoupon] = useState<AppliedCouponState | null>(null);

  // Checkout state
  const [submitting, setSubmitting] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    api
      .get<PaymentConfigResponse>('/payments/config')
      .then((res) => {
        if (active && res.data) {
          setPaymentConfig(res.data);
        }
      })
      .catch(() => {
        // Keep safe launch fallback if config request fails temporarily
      })
      .finally(() => {
        if (active) setConfigLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // Reset applied coupon whenever selected course changes
  useEffect(() => {
    setAppliedCoupon(null);
    setCouponError(null);
    setCheckoutError(null);
  }, [selectedCourse?.id]);

  const currencyCode = selectedCourse?.currency || 'GBP';
  const currencySymbol = currencyCode === 'USD' ? '$' : currencyCode === 'EUR' ? '€' : '£';
  const courseFee = selectedCourse?.fee !== undefined ? Number(selectedCourse.fee) : 750;
  const formattedFee = `${currencySymbol}${courseFee.toFixed(2)}`;
  const finalDisplayFee = appliedCoupon ? appliedCoupon.finalFormatted : formattedFee;

  const formatLaunchDuration = (raw?: string) => {
    if (!raw || !raw.trim()) return '40Hrs';
    return raw.trim();
  };

  const handleApplyCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCourse || !couponInput.trim()) return;

    setApplyingCoupon(true);
    setCouponError(null);
    try {
      const res = await api.post<AppliedCouponState>('/payments/validate-coupon', {
        courseId: selectedCourse.id,
        code: couponInput.trim().toUpperCase(),
      });
      if (res.data) {
        setAppliedCoupon(res.data);
        setCouponInput(res.data.code);
      }
    } catch (err: any) {
      setAppliedCoupon(null);
      setCouponError(err?.message || 'Unable to apply coupon code.');
    } finally {
      setApplyingCoupon(false);
    }
  };

  const handleClearCoupon = () => {
    setAppliedCoupon(null);
    setCouponError(null);
    setCouponInput('');
  };

  const handleStartCheckout = async () => {
    if (!selectedCourse || submitting) return;
    setSubmitting(true);
    setCheckoutError(null);
    try {
      const result = await startStripeCheckout(selectedCourse.id, appliedCoupon?.code || null);
      if (result?.freeUnlock) {
        navigate(`/my-course?courseId=${selectedCourse.id}`);
        return;
      }
      if (result?.checkoutUrl) {
        window.location.href = result.checkoutUrl;
        return;
      }
      setCheckoutError('Unable to open Stripe Checkout URL. Please try again.');
    } catch (err: any) {
      setCheckoutError(err?.message || 'Failed to initiate payment checkout.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <DashboardLayout headerSubtitle="COURSE PAYMENT">
      <div className="max-w-5xl mx-auto space-y-6 pb-12">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            to="/dashboard"
            className="inline-flex items-center space-x-1.5 text-xs font-bold text-slate-600 hover:text-slate-900 bg-white border border-slate-200 px-3.5 py-2 rounded-xl transition-colors"
          >
            <ArrowLeft className="w-4 h-4 text-amber-600" />
            <span>Back to Student Dashboard</span>
          </Link>

          {paymentConfig.paymentsEnabled && paymentConfig.mode === 'test' && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-extrabold uppercase tracking-wider">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Stripe Test Mode Active</span>
            </span>
          )}
        </div>

        {canceled && (
          <div className="bg-amber-50 border border-amber-200 text-amber-900 px-4 py-3 rounded-2xl text-xs font-semibold flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              Checkout was canceled before completion. You can apply a coupon or resume payment anytime below.
            </span>
          </div>
        )}

        {!selectedCourse ? (
          <div className="bg-white rounded-3xl p-8 border border-slate-200 text-center space-y-3">
            <BookOpen className="w-10 h-10 text-amber-500 mx-auto" />
            <h2 className="text-lg font-extrabold text-[#0A192F]">No Course Selected</h2>
            <p className="text-xs text-slate-500">
              Return to your Dashboard to view available training programs.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
            {/* Left Card: Enrolled State / Pre-Launch State / Live Stripe Checkout */}
            <div className="bg-white rounded-3xl p-8 sm:p-10 border border-slate-200/80 shadow-xs flex flex-col justify-center space-y-5">
              {configLoading ? (
                <div className="py-12 text-center space-y-3">
                  <Loader2 className="w-7 h-7 animate-spin text-amber-500 mx-auto" />
                  <p className="text-xs font-semibold text-slate-500">Loading payment gateway status...</p>
                </div>
              ) : isAlreadyEnrolled ? (
                <div className="space-y-5">
                  <span className="inline-flex items-center gap-1.5 bg-emerald-50 border border-emerald-200 text-emerald-800 px-3.5 py-1 rounded-full text-[11px] font-extrabold uppercase tracking-wider">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Enrolled</span>
                  </span>
                  <h1 className="text-2xl sm:text-3xl font-black text-[#0A192F]">
                    You Already Own Full Access
                  </h1>
                  <p className="text-sm text-slate-600 leading-relaxed">
                    Your enrollment for <strong>{selectedCourse.title || selectedCourse.name}</strong> is active.
                  </p>
                  <button
                    type="button"
                    onClick={() => navigate(`/my-course?courseId=${selectedCourse.id}`)}
                    className="inline-flex items-center gap-2 px-6 py-3.5 rounded-2xl bg-[#0A192F] hover:bg-slate-800 text-white font-extrabold text-sm transition-colors cursor-pointer"
                  >
                    <span>Open Full Course</span>
                    <ArrowRight className="w-4 h-4 text-amber-400" />
                  </button>
                </div>
              ) : !paymentConfig.paymentsEnabled ? (
                <>
                  <span className="inline-block w-fit bg-amber-50 border border-amber-200/80 text-[#8A5A12] px-3.5 py-1 rounded-full text-[11px] font-extrabold uppercase tracking-wider">
                    COURSE LAUNCH
                  </span>

                  <h1 className="text-3xl sm:text-4xl font-black text-[#0A192F] tracking-tight leading-[1.12]">
                    Launching in January 2027
                  </h1>

                  <p className="text-sm sm:text-base text-slate-600 leading-relaxed max-w-md">
                    We&apos;ll email you with payment instructions when the online course launches in January 2027.
                  </p>

                  <div className="bg-amber-50/90 border-l-4 border-[#F5A623] rounded-r-xl px-4 py-3.5">
                    <p className="text-sm font-bold text-[#6E4911]">
                      No payment is required at this stage.
                    </p>
                  </div>

                  <div className="pt-1">
                    <Link
                      to="/help-support"
                      className="text-sm font-semibold text-[#1E3A8A] hover:underline inline-block"
                    >
                      Questions? Contact the training team.
                    </Link>
                  </div>
                </>
              ) : (
                <div className="space-y-5">
                  <div className="space-y-2">
                    <span className="inline-flex items-center gap-1.5 w-fit bg-amber-50 border border-amber-200/80 text-[#8A5A12] px-3.5 py-1 rounded-full text-[11px] font-extrabold uppercase tracking-wider">
                      <Lock className="w-3 h-3" />
                      <span>Secure Stripe Checkout</span>
                    </span>
                    <h1 className="text-2xl sm:text-3xl font-black text-[#0A192F] tracking-tight">
                      Complete Course Enrollment
                    </h1>
                    <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                      Unlock all curriculum modules, assignments, discussions, final exam, and CPD certification immediately after payment.
                    </p>
                  </div>

                  {/* Admin-Issued Coupon Code Input */}
                  <div className="bg-slate-50 rounded-2xl p-4 border border-slate-200/80 space-y-3">
                    <label className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-slate-600">
                      <Tag className="w-3.5 h-3.5 text-amber-600" />
                      <span>Have a Discount Coupon Code?</span>
                    </label>

                    {appliedCoupon ? (
                      <div className="flex items-center justify-between gap-2 bg-emerald-50 border border-emerald-200 rounded-xl px-3.5 py-2.5">
                        <div className="text-xs">
                          <span className="font-mono font-black text-emerald-900">
                            {appliedCoupon.code}
                          </span>
                          <span className="text-emerald-700 font-semibold ml-2">
                            {appliedCoupon.discountPercent}% OFF (&minus;{appliedCoupon.discountFormatted})
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={handleClearCoupon}
                          className="p-1 text-emerald-700 hover:text-rose-700 rounded-lg cursor-pointer"
                          title="Remove coupon"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    ) : (
                      <form onSubmit={handleApplyCoupon} className="flex items-center gap-2">
                        <input
                          type="text"
                          value={couponInput}
                          onChange={(e) => {
                            setCouponInput(e.target.value.toUpperCase());
                            setCouponError(null);
                          }}
                          placeholder="Enter code (e.g. FELLOW20)"
                          className="flex-1 px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-mono font-bold uppercase text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-400"
                        />
                        <button
                          type="submit"
                          disabled={applyingCoupon || !couponInput.trim()}
                          className="px-4 py-2.5 rounded-xl bg-[#0A192F] hover:bg-slate-800 disabled:opacity-50 text-white font-bold text-xs transition-colors cursor-pointer whitespace-nowrap"
                        >
                          {applyingCoupon ? 'Checking...' : 'Apply'}
                        </button>
                      </form>
                    )}

                    {couponError && (
                      <p className="text-[11px] font-semibold text-rose-600 flex items-center gap-1">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                        <span>{couponError}</span>
                      </p>
                    )}
                  </div>

                  {checkoutError && (
                    <div className="bg-rose-50 border border-rose-200 text-rose-800 px-3.5 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                      <span>{checkoutError}</span>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={handleStartCheckout}
                    disabled={submitting}
                    className="w-full py-4 px-6 rounded-2xl bg-gradient-to-r from-[#FDB813] to-[#F5A623] hover:from-[#F5A623] hover:to-[#E0951C] disabled:opacity-60 text-[#0A192F] font-black text-sm shadow-sm transition-all flex items-center justify-center gap-2 cursor-pointer"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Redirecting to Stripe...</span>
                      </>
                    ) : appliedCoupon?.isFreeUnlock ? (
                      <>
                        <CheckCircle2 className="w-4 h-4" />
                        <span>Unlock Course Free with Coupon</span>
                      </>
                    ) : (
                      <>
                        <CreditCard className="w-4 h-4" />
                        <span>
                          Pay {finalDisplayFee} {currencyCode} &amp; Unlock Course
                        </span>
                      </>
                    )}
                  </button>

                  <p className="text-[11px] text-slate-500 leading-relaxed">
                    Payments are processed securely via Stripe Checkout. All course enrollments are final and non-refundable &mdash; see our{' '}
                    <Link to="/terms" className="text-[#1E3A8A] font-semibold hover:underline">
                      Terms
                    </Link>{' '}
                    and{' '}
                    <Link to="/refund-policy" className="text-[#1E3A8A] font-semibold hover:underline">
                      Refund Policy
                    </Link>
                    .
                  </p>
                </div>
              )}
            </div>

            {/* Right Card: Course Overview Summary */}
            <div className="bg-[#0A192F] text-white rounded-3xl p-8 sm:p-10 shadow-xl border border-slate-800 flex flex-col justify-between space-y-6">
              <div className="space-y-3">
                {selectableCourses.length > 1 && !courseId && (
                  <div className="pb-1">
                    <label className="block text-[11px] font-bold text-slate-300 mb-1">
                      Select Course
                    </label>
                    <select
                      value={selectedCourse.id}
                      onChange={(e) => setManualCourseId(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs font-bold text-white focus:outline-none focus:ring-2 focus:ring-amber-400"
                    >
                      {selectableCourses.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.title || c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <h2 className="text-2xl sm:text-[28px] font-black leading-snug text-white">
                  {selectedCourse.title || selectedCourse.name}
                </h2>
                <p className="text-sm text-slate-300 leading-relaxed">
                  {selectedCourse.shortDescription || selectedCourse.description}
                </p>
              </div>

              <div className="border-t border-slate-800 divide-y divide-slate-800/90 text-sm">
                <div className="py-3.5 flex items-center justify-between gap-4">
                  <span className="text-slate-400 font-medium">Duration</span>
                  <span className="font-bold text-white">
                    {formatLaunchDuration(selectedCourse.duration)}
                  </span>
                </div>
                <div className="py-3.5 flex items-center justify-between gap-4">
                  <span className="text-slate-400 font-medium">Curriculum</span>
                  <span className="font-bold text-white">
                    {selectedCourse.modules?.length || 0} modules
                  </span>
                </div>
                <div className="py-3.5 flex items-center justify-between gap-4">
                  <span className="text-slate-400 font-medium">Certification</span>
                  <span className="font-bold text-white">Included on completion</span>
                </div>
                {appliedCoupon && (
                  <>
                    <div className="py-3 flex items-center justify-between gap-4">
                      <span className="text-slate-400 font-medium">Original fee</span>
                      <span className="font-mono text-slate-400 line-through">
                        {appliedCoupon.originalFormatted} {currencyCode}
                      </span>
                    </div>
                    <div className="py-3 flex items-center justify-between gap-4">
                      <span className="text-emerald-400 font-medium">
                        Coupon ({appliedCoupon.code} &middot; {appliedCoupon.discountPercent}% OFF)
                      </span>
                      <span className="font-mono font-bold text-emerald-400">
                        &minus;{appliedCoupon.discountFormatted} {currencyCode}
                      </span>
                    </div>
                  </>
                )}
                <div className="pt-3.5 flex items-center justify-between gap-4">
                  <span className="text-slate-400 font-medium">
                    {appliedCoupon ? 'Total payable' : 'Course fee'}
                  </span>
                  <span className="font-black text-[#F5A623] text-base font-mono">
                    {finalDisplayFee} {currencyCode}
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </DashboardLayout>
  );
};
