import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  Loader2,
  Receipt,
} from 'lucide-react';
import { DashboardLayout } from '../../components/dashboard/DashboardLayout';
import {
  PaymentReceiptCard,
  type ReceiptPaymentData,
} from '../../components/payment/PaymentReceiptCard';
import { api } from '../../lib/api';

export const ReceiptsPage: React.FC = () => {
  const [receipts, setReceipts] = useState<ReceiptPaymentData[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedReceipt, setSelectedReceipt] = useState<ReceiptPaymentData | null>(null);

  useEffect(() => {
    let active = true;
    api
      .get<{ receipts: ReceiptPaymentData[] }>('/payments/my-receipts')
      .then((res) => {
        if (!active) return;
        setReceipts(res.data?.receipts || []);
      })
      .catch((err: any) => {
        if (!active) return;
        setError(err?.message || 'Unable to load payment receipts.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  return (
    <DashboardLayout headerTitle="Payment Receipts & Billing History" headerSubtitle="MY RECEIPTS">
      <div className={`max-w-4xl mx-auto space-y-6 pb-12 ${selectedReceipt ? 'print:hidden' : ''}`}>
        <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
          <Link
            to="/profile"
            className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 hover:text-slate-900 bg-white border border-slate-200 px-3.5 py-2 rounded-xl transition-colors"
          >
            <ArrowLeft className="w-4 h-4 text-amber-600" />
            <span>Back to Profile</span>
          </Link>

          <span className="text-xs font-bold text-slate-500">
            {receipts.length} {receipts.length === 1 ? 'Receipt' : 'Receipts'} Recorded
          </span>
        </div>

        {loading ? (
          <div className="bg-white rounded-3xl p-12 border border-slate-200 text-center space-y-3">
            <Loader2 className="w-8 h-8 animate-spin text-amber-500 mx-auto" />
            <p className="text-xs font-bold text-slate-500">Loading your payment receipts...</p>
          </div>
        ) : error ? (
          <div className="bg-rose-50 border border-rose-200 text-rose-800 p-4 rounded-2xl text-xs flex items-center gap-2 font-semibold">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{error}</span>
          </div>
        ) : receipts.length === 0 ? (
          <div className="bg-white rounded-3xl p-10 border border-slate-200 text-center space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-center mx-auto">
              <Receipt className="w-6 h-6 text-amber-600" />
            </div>
            <div className="space-y-1">
              <h2 className="text-base font-black text-[#0A192F]">No Payment Receipts Yet</h2>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Your official course enrollment receipts will appear here once you complete a course payment.
              </p>
            </div>
            <Link
              to="/dashboard"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0A192F] hover:bg-slate-800 text-white text-xs font-extrabold transition-colors"
            >
              <BookOpen className="w-3.5 h-3.5 text-amber-400" />
              <span>Browse Courses</span>
            </Link>
          </div>
        ) : (
          <div className="space-y-3">
            {receipts.map((item) => {
              const dt = item.paidAt || item.createdAt;
              const dateLabel = dt
                ? new Date(dt).toLocaleDateString('en-GB', {
                    day: '2-digit',
                    month: 'short',
                    year: 'numeric',
                  })
                : '';

              return (
                <div
                  key={item.id || item.transactionRef}
                  className="bg-white rounded-3xl p-5 sm:p-6 border border-slate-200/80 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:border-amber-300/80 transition-colors"
                >
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-black text-slate-900 bg-slate-100 px-2.5 py-0.5 rounded-lg border border-slate-200">
                        {item.transactionRef}
                      </span>
                      <span className="inline-flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                        <CheckCircle2 className="w-3 h-3" />
                        <span>{item.status === 'COMPLETED' ? 'PAID' : item.status}</span>
                      </span>
                      {item.couponCode && (
                        <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800">
                          {item.couponCode} (-{item.discountPercent}%)
                        </span>
                      )}
                    </div>

                    <h3 className="text-sm sm:text-base font-extrabold text-[#0A192F] truncate">
                      {item.course?.title || item.tier}
                    </h3>

                    <p className="text-[11px] text-slate-500">
                      {dateLabel} &bull; {item.paymentMethod}
                    </p>
                  </div>

                  <div className="flex sm:flex-col items-center sm:items-end justify-between gap-2 shrink-0">
                    <div className="text-base sm:text-lg font-black font-mono text-amber-700">
                      {item.amount} {item.currency}
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedReceipt(item)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0A192F] hover:bg-slate-800 text-white font-bold text-xs transition-colors cursor-pointer"
                    >
                      <Receipt className="w-3.5 h-3.5 text-amber-400" />
                      <span>Receipt</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Inline Official VAT Academy Receipt Modal */}
      {selectedReceipt && (
        <div className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto print:static print:bg-white print:p-0">
          <div className="w-full max-w-3xl my-auto">
            <PaymentReceiptCard
              payment={selectedReceipt}
              onClose={() => setSelectedReceipt(null)}
            />
          </div>
        </div>
      )}
    </DashboardLayout>
  );
};
