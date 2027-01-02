import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AlertCircle, ArrowLeft, ArrowRight, Loader2 } from 'lucide-react';
import { DashboardLayout } from '../../components/dashboard/DashboardLayout';
import {
  PaymentReceiptCard,
  type ReceiptPaymentData,
} from '../../components/payment/PaymentReceiptCard';
import { api } from '../../lib/api';

export const ReceiptPage: React.FC = () => {
  const { transactionRef } = useParams<{ transactionRef: string }>();
  const navigate = useNavigate();

  const [payment, setPayment] = useState<ReceiptPaymentData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (!transactionRef) {
      setError('Missing transaction reference.');
      setLoading(false);
      return;
    }

    api
      .get<ReceiptPaymentData>(`/payments/receipt/${encodeURIComponent(transactionRef)}`)
      .then((res) => {
        if (!active) return;
        if (res.data) {
          setPayment(res.data);
        } else {
          setError('Receipt details could not be loaded.');
        }
      })
      .catch((err: any) => {
        if (!active) return;
        setError(err?.message || 'Unable to load payment receipt.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [transactionRef]);

  return (
    <DashboardLayout headerSubtitle="PAYMENT RECEIPT">
      <div className="max-w-3xl mx-auto space-y-5 pb-12 print:pb-0">
        <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
          <button
            type="button"
            onClick={() => navigate(-1)}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 hover:text-slate-900 bg-white border border-slate-200 px-3.5 py-2 rounded-xl transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4 text-amber-600" />
            <span>Back</span>
          </button>

          {payment?.courseId && (
            <Link
              to={`/my-course?courseId=${payment.courseId}`}
              className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#0A192F] bg-amber-400 hover:bg-amber-300 px-4 py-2 rounded-xl transition-colors"
            >
              <span>Open Course</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          )}
        </div>

        {loading ? (
          <div className="bg-white rounded-3xl p-12 border border-slate-200 text-center space-y-3">
            <Loader2 className="w-8 h-8 animate-spin text-amber-500 mx-auto" />
            <p className="text-xs font-bold text-slate-500">Loading your official receipt...</p>
          </div>
        ) : error || !payment ? (
          <div className="bg-white rounded-3xl p-10 border border-rose-200 text-center space-y-4">
            <AlertCircle className="w-10 h-10 text-rose-600 mx-auto" />
            <h1 className="text-lg font-black text-[#0A192F]">Receipt Not Available</h1>
            <p className="text-xs text-slate-600">{error || 'Payment record not found.'}</p>
            <Link
              to="/dashboard"
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#0A192F] text-white font-bold text-xs"
            >
              <span>Return to Dashboard</span>
            </Link>
          </div>
        ) : (
          <PaymentReceiptCard payment={payment} />
        )}
      </div>
    </DashboardLayout>
  );
};
