import React, { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  CreditCard,
  Lock,
  Loader2,
  ShieldCheck,
  AlertCircle,
  PlayCircle,
  Clock,
  Award,
} from 'lucide-react';
import { DashboardLayout } from '../../components/dashboard/DashboardLayout';
import { useAuth } from '../../context/AuthContext';
import { useCourse } from '../../context/CourseContext';
import { sanitizeErrorMessage } from '../../lib/api';

export const PaymentPage: React.FC = () => {
  const navigate = useNavigate();
  const { courseId } = useParams<{ courseId?: string }>();
  const { user } = useAuth();
  const { myCourses, availableCourses, courses, purchaseCourse, setActiveCourseId } = useCourse();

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
  const effectiveCourseId = courseId || manualCourseId || availableCourses[0]?.id || selectableCourses[0]?.id || '';
  const selectedCourse = selectableCourses.find((c) => c.id === effectiveCourseId) || selectableCourses[0] || null;

  const isAlreadyEnrolled = Boolean(selectedCourse && myCourses.some((mc) => mc.id === selectedCourse.id));

  // Dummy Checkout Card Form State
  const [cardholderName, setCardholderName] = useState(user?.fullName || '');
  const [cardNumber, setCardNumber] = useState('4242 4242 4242 4242');
  const [expiryDate, setExpiryDate] = useState('12/28');
  const [cvc, setCvc] = useState('123');
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<{
    transactionRef: string;
    amount: string;
    courseTitle: string;
    courseId: string;
  } | null>(null);

  const handleCardNumberChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value.replace(/\D/g, '').slice(0, 16);
    setCardNumber(raw.replace(/(\d{4})(?=\d)/g, '$1 '));
  };

  const handleExpiryChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    let raw = e.target.value.replace(/\D/g, '').slice(0, 4);
    if (raw.length >= 3) {
      raw = `${raw.slice(0, 2)}/${raw.slice(2)}`;
    }
    setExpiryDate(raw);
  };

  const handleCvcChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setCvc(e.target.value.replace(/\D/g, '').slice(0, 4));
  };

  const currencyCode = selectedCourse?.currency || 'GBP';
  const currencySymbol = currencyCode === 'USD' ? '$' : currencyCode === 'EUR' ? '€' : '£';
  const courseFee = selectedCourse?.fee !== undefined ? Number(selectedCourse.fee) : 750.0;
  const formattedFee = `${currencySymbol}${courseFee.toFixed(2)}`;

  const handleSubmitPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCourse || isProcessing) return;
    setError(null);

    const digits = cardNumber.replace(/\s/g, '');
    if (!cardholderName.trim()) {
      setError('Please enter cardholder name.');
      return;
    }
    if (digits.length < 12) {
      setError('Please enter a valid card number.');
      return;
    }
    if (expiryDate.trim().length < 4) {
      setError('Please enter a valid expiry date (MM/YY).');
      return;
    }
    if (cvc.trim().length < 3) {
      setError('Please enter a valid 3-4 digit CVC.');
      return;
    }

    setIsProcessing(true);
    try {
      const cardLast4 = digits.slice(-4) || '4242';
      const res = await purchaseCourse(selectedCourse.id, cardLast4);
      setActiveCourseId(selectedCourse.id);
      setReceipt({
        transactionRef: res?.payment?.transactionRef || `VA-TXN-${Math.floor(100000 + Math.random() * 900000)}`,
        amount: res?.payment?.amount || formattedFee,
        courseTitle: selectedCourse.title || selectedCourse.name,
        courseId: selectedCourse.id,
      });
    } catch (err: any) {
      setError(sanitizeErrorMessage(err?.message, 'Payment could not be completed. Please try again.'));
    } finally {
      setIsProcessing(false);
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

          <span className="inline-flex items-center space-x-1.5 text-[11px] font-bold uppercase tracking-wider bg-amber-50 text-amber-800 border border-amber-200 px-3 py-1 rounded-full">
            <CreditCard className="w-3.5 h-3.5 text-amber-600" />
            <span>Sandbox / Dummy Payment Page</span>
          </span>
        </div>

        {receipt ? (
          <div className="bg-white rounded-3xl p-8 border border-emerald-200 shadow-lg max-w-xl mx-auto text-center space-y-5 animate-fade-in">
            <div className="w-16 h-16 rounded-2xl bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-9 h-9" />
            </div>
            <div className="space-y-1">
              <span className="text-[10px] font-black uppercase tracking-widest text-emerald-700 bg-emerald-50 border border-emerald-200 px-3 py-1 rounded-full">
                Payment Successful
              </span>
              <h1 className="text-2xl font-black text-[#0A192F] pt-2">Full Course Unlocked!</h1>
              <p className="text-xs text-slate-500">
                All modules, clinical video lessons, assignments, and certification exams are now active.
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 text-left space-y-2 text-xs">
              <div className="flex justify-between gap-3">
                <span className="text-slate-500 font-semibold">Transaction Ref:</span>
                <span className="font-mono font-bold text-slate-900">{receipt.transactionRef}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-slate-500 font-semibold">Course Unlocked:</span>
                <span className="font-bold text-slate-900 text-right">{receipt.courseTitle}</span>
              </div>
              <div className="flex justify-between gap-3 pt-1.5 border-t border-slate-200">
                <span className="text-slate-500 font-semibold">Amount Paid:</span>
                <span className="font-mono font-black text-emerald-700 text-sm">{receipt.amount}</span>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-3 pt-2">
              <button
                type="button"
                onClick={() => navigate(`/my-course?courseId=${receipt.courseId}`)}
                className="flex-1 py-3 px-4 bg-[#F5A623] hover:bg-[#E0951C] text-slate-950 font-black text-xs rounded-xl shadow-md transition-all cursor-pointer inline-flex items-center justify-center space-x-1.5"
              >
                <PlayCircle className="w-4 h-4" />
                <span>Start Remaining Course Videos</span>
              </button>
              <button
                type="button"
                onClick={() => navigate('/dashboard')}
                className="py-3 px-4 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 font-bold text-xs rounded-xl transition-colors cursor-pointer"
              >
                Back to Dashboard
              </button>
            </div>
          </div>
        ) : !selectedCourse ? (
          <div className="bg-white rounded-3xl p-8 border border-slate-200 text-center space-y-3">
            <BookOpen className="w-10 h-10 text-amber-500 mx-auto" />
            <h2 className="text-lg font-extrabold text-[#0A192F]">No Course Selected for Payment</h2>
            <p className="text-xs text-slate-500">Return to your Dashboard to select an available course.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left: Course Summary */}
            <div className="lg:col-span-5 bg-[#0A192F] text-white rounded-3xl p-6 sm:p-7 space-y-5 shadow-xl border border-slate-800">
              <div className="space-y-2">
                <span className="text-[10px] font-mono font-bold uppercase tracking-widest text-amber-400">
                  Course Tuition Checkout
                </span>
                {selectableCourses.length > 1 && !courseId && (
                  <div className="pt-1">
                    <label className="block text-[11px] font-bold text-slate-300 mb-1">Select Course</label>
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
                <h1 className="text-xl font-black leading-snug">{selectedCourse.title || selectedCourse.name}</h1>
                <p className="text-xs text-slate-300 leading-relaxed">
                  {selectedCourse.shortDescription || selectedCourse.description}
                </p>
              </div>

              <div className="p-4 rounded-2xl bg-slate-900/90 border border-slate-800 space-y-2.5 text-xs">
                <div className="flex items-center justify-between text-slate-300">
                  <span className="flex items-center space-x-1.5">
                    <Clock className="w-3.5 h-3.5 text-amber-400" />
                    <span>Duration</span>
                  </span>
                  <span className="font-bold text-white">{selectedCourse.duration || '6 Months'}</span>
                </div>
                <div className="flex items-center justify-between text-slate-300">
                  <span className="flex items-center space-x-1.5">
                    <BookOpen className="w-3.5 h-3.5 text-amber-400" />
                    <span>Paid Curriculum</span>
                  </span>
                  <span className="font-bold text-white">{selectedCourse.modules?.length || 0} Modules</span>
                </div>
                <div className="flex items-center justify-between text-slate-300">
                  <span className="flex items-center space-x-1.5">
                    <Award className="w-3.5 h-3.5 text-amber-400" />
                    <span>Certification</span>
                  </span>
                  <span className="font-bold text-emerald-400">Included on Completion</span>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-800 flex items-baseline justify-between">
                <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Total Fee</span>
                <div className="text-right">
                  <span className="text-3xl font-black text-amber-400 font-mono">{formattedFee}</span>
                  <span className="text-xs font-mono text-slate-400 ml-1">{currencyCode}</span>
                </div>
              </div>
            </div>

            {/* Right: Dummy Checkout Form */}
            <div className="lg:col-span-7 bg-white rounded-3xl p-6 sm:p-8 border border-slate-200/90 shadow-xs space-y-5">
              <div>
                <h2 className="text-xl font-extrabold text-[#0A192F]">Complete Course Payment</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Demo payment form — submit test card details below to unlock all paid course videos immediately.
                </p>
              </div>

              {isAlreadyEnrolled ? (
                <div className="p-5 rounded-2xl bg-emerald-50 border border-emerald-200 space-y-3">
                  <div className="flex items-center space-x-2 text-emerald-800 font-bold text-sm">
                    <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                    <span>You are already enrolled in this course!</span>
                  </div>
                  <p className="text-xs text-emerald-700">
                    All remaining modules and video lessons are already unlocked on your account.
                  </p>
                  <button
                    type="button"
                    onClick={() => navigate(`/my-course?courseId=${selectedCourse.id}`)}
                    className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl cursor-pointer transition-colors"
                  >
                    Go to My Course
                  </button>
                </div>
              ) : (
                <form onSubmit={handleSubmitPayment} className="space-y-4" noValidate>
                  {error && (
                    <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 flex items-start space-x-2 text-xs text-rose-700 font-medium">
                      <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                      <span>{error}</span>
                    </div>
                  )}

                  <div className="p-3.5 rounded-xl bg-amber-50/70 border border-amber-200 text-xs text-amber-900 flex items-start space-x-2">
                    <ShieldCheck className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <span>
                      <strong>Sandbox Mode:</strong> Pre-filled test card (<code className="font-mono">4242 4242 4242 4242</code>) simulates payment clearance and activates your enrollment.
                    </span>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-700 mb-1.5">
                      Cardholder Name
                    </label>
                    <input
                      type="text"
                      value={cardholderName}
                      onChange={(e) => setCardholderName(e.target.value)}
                      placeholder="Name on card"
                      className="w-full h-11 px-3.5 bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-500 focus:bg-white"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-700 mb-1.5">
                      Card Number
                    </label>
                    <div className="relative">
                      <CreditCard className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                      <input
                        type="text"
                        inputMode="numeric"
                        value={cardNumber}
                        onChange={handleCardNumberChange}
                        placeholder="4242 4242 4242 4242"
                        className="w-full h-11 pl-10 pr-3.5 bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-500 focus:bg-white"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3.5">
                    <div>
                      <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-700 mb-1.5">
                        Expiry Date (MM/YY)
                      </label>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={expiryDate}
                        onChange={handleExpiryChange}
                        placeholder="12/28"
                        className="w-full h-11 px-3.5 bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-500 focus:bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-700 mb-1.5">
                        CVC / CVV
                      </label>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={cvc}
                        onChange={handleCvcChange}
                        placeholder="123"
                        className="w-full h-11 px-3.5 bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-500 focus:bg-white"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={isProcessing}
                    className="w-full py-3.5 px-5 bg-[#F5A623] hover:bg-[#E0951C] disabled:opacity-70 text-slate-950 font-black text-xs sm:text-sm rounded-xl shadow-md transition-all cursor-pointer inline-flex items-center justify-center space-x-2"
                  >
                    {isProcessing ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin text-slate-950" />
                        <span>Processing Payment...</span>
                      </>
                    ) : (
                      <>
                        <Lock className="w-4 h-4 text-slate-950" />
                        <span>Pay {formattedFee} &amp; Unlock Remaining Videos</span>
                      </>
                    )}
                  </button>
                </form>
              )}
            </div>
          </div>
        )}
      </div>
    </DashboardLayout>
  );
};
