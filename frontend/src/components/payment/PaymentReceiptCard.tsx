import React from 'react';
import { CheckCircle2, Download, Printer, ShieldCheck, X } from 'lucide-react';

export interface ReceiptPaymentData {
  id?: string;
  transactionRef: string;
  candidateName: string;
  email: string;
  tier: string;
  amount: string;
  currency: string;
  originalAmountMinor?: number | null;
  discountAmountMinor?: number | null;
  amountMinor?: number | null;
  paymentMethod: string;
  cardLast4?: string | null;
  status: string;
  couponCode?: string | null;
  discountPercent?: number | null;
  paidAt?: string | null;
  createdAt?: string | null;
  courseId?: string | null;
  course?: {
    id?: string;
    title: string;
    duration?: string | null;
  } | null;
  user?: {
    fullName?: string;
    email?: string;
    title?: string | null;
    organization?: string | null;
  } | null;
}

interface PaymentReceiptCardProps {
  payment: ReceiptPaymentData;
  onClose?: () => void;
  showActions?: boolean;
}

function formatMinor(minor: number, currency = 'GBP'): string {
  const code = (currency || 'GBP').toUpperCase();
  const sym = code === 'USD' ? '$' : code === 'EUR' ? '€' : code === 'GBP' ? '£' : `${code} `;
  return `${sym}${(minor / 100).toFixed(2)}`;
}

export const PaymentReceiptCard: React.FC<PaymentReceiptCardProps> = ({
  payment,
  onClose,
  showActions = true,
}) => {
  const currency = (payment.currency || 'GBP').toUpperCase();
  const courseTitle = payment.course?.title || payment.tier;
  const durationLabel = payment.course?.duration || 'Online Fellowship';
  const issueTimestamp = payment.paidAt || payment.createdAt || new Date().toISOString();
  const formattedDate = new Date(issueTimestamp).toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  const hasDiscount =
    Boolean(payment.couponCode) &&
    typeof payment.discountAmountMinor === 'number' &&
    payment.discountAmountMinor > 0;

  const originalFeeDisplay =
    typeof payment.originalAmountMinor === 'number' && payment.originalAmountMinor > 0
      ? formatMinor(payment.originalAmountMinor, currency)
      : payment.amount;

  const discountDisplay =
    typeof payment.discountAmountMinor === 'number' && payment.discountAmountMinor > 0
      ? formatMinor(payment.discountAmountMinor, currency)
      : null;

  const isPaid = payment.status?.toUpperCase() === 'COMPLETED';

  return (
    <div className="bg-white rounded-3xl border border-slate-200 shadow-lg overflow-hidden print:shadow-none print:border print:border-slate-300 print:rounded-xl">
      {/* Branded Light Header with Full Logo & Gold Accent */}
      <div className="bg-white px-6 sm:px-8 py-6 text-[#0A192F] border-b-4 border-[#F5A623] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-2">
          <img
            src="/logo.png"
            alt="Virtual Autopsy Global Solutions"
            className="h-11 sm:h-12 w-auto object-contain"
          />
          <div>
            <p className="text-[11px] font-extrabold uppercase tracking-[0.16em] text-[#B45309]">
              Payment Receipt
            </p>
            <p className="text-[11px] text-slate-600">
              United Kingdom &bull; training@virtualautopsyuk.com
            </p>
          </div>
        </div>

        <div className="text-left sm:text-right shrink-0 space-y-1.5">
          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-extrabold uppercase tracking-wider border ${
              isPaid
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-amber-50 text-amber-800 border-amber-200'
            }`}
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>{isPaid ? 'PAID' : payment.status}</span>
          </span>
          <div className="font-mono text-xs text-slate-600 font-bold">
            #{payment.transactionRef}
          </div>
        </div>
      </div>

      {/* Receipt Metadata Grid */}
      <div className="p-6 sm:p-8 space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-slate-50 rounded-2xl p-4 sm:p-5 border border-slate-200/80 text-xs">
          <div className="space-y-1">
            <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
              Billed To
            </p>
            <p className="text-sm font-black text-[#0A192F]">{payment.candidateName}</p>
            <p className="font-mono text-[11px] text-slate-600">{payment.email}</p>
          </div>

          <div className="space-y-1.5 sm:text-right">
            <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
              Transaction Details
            </p>
            <div className="flex sm:justify-end gap-2">
              <span className="text-slate-500">Issue Date:</span>
              <span className="font-bold text-slate-900">{formattedDate}</span>
            </div>
            <div className="flex sm:justify-end gap-2">
              <span className="text-slate-500">Payment Method:</span>
              <span className="font-bold text-slate-900">{payment.paymentMethod}</span>
            </div>
            <div className="flex sm:justify-end gap-2">
              <span className="text-slate-500">Currency:</span>
              <span className="font-mono font-bold text-slate-900">{currency}</span>
            </div>
          </div>
        </div>

        {/* Itemized Line-Item Breakdown */}
        <div className="border border-slate-200 rounded-2xl overflow-hidden">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-slate-100/80 border-b border-slate-200 text-slate-500 uppercase text-[10px] tracking-wider">
                <th className="py-3 px-4 font-extrabold">Description</th>
                <th className="py-3 px-4 font-extrabold text-right">Amount ({currency})</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              <tr>
                <td className="py-4 px-4">
                  <div className="font-extrabold text-[#0A192F] text-sm">{courseTitle}</div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    Online curriculum modules, assessments, discussions &amp; CPD certification ({durationLabel})
                  </div>
                </td>
                <td className="py-4 px-4 text-right font-mono font-bold text-slate-800 align-top">
                  {originalFeeDisplay}
                </td>
              </tr>

              {hasDiscount && discountDisplay && (
                <tr className="bg-emerald-50/50">
                  <td className="py-3 px-4">
                    <div className="font-bold text-emerald-800">
                      Institutional / Promo Coupon ({payment.couponCode})
                    </div>
                    <div className="text-[11px] text-emerald-700">
                      {payment.discountPercent}% discount applied at enrollment
                    </div>
                  </td>
                  <td className="py-3 px-4 text-right font-mono font-bold text-emerald-700">
                    &minus;{discountDisplay}
                  </td>
                </tr>
              )}
            </tbody>
            <tfoot>
              <tr className="bg-[#0A192F]/5 border-t-2 border-slate-200">
                <td className="py-3.5 px-4 font-black text-[#0A192F] text-sm">
                  Total Paid
                </td>
                <td className="py-3.5 px-4 text-right font-mono font-black text-amber-700 text-lg">
                  {payment.amount} {currency}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>

        {/* Compliance & Verification Note */}
        <div className="flex items-start gap-2.5 bg-amber-50/70 border border-amber-200/80 rounded-2xl p-3.5 text-[11px] text-amber-950 leading-relaxed">
          <ShieldCheck className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <div>
            Issued electronically by Virtual Autopsy Global Solutions Ltd, United Kingdom. Keep Transaction Reference{' '}
            <span className="font-mono font-bold">{payment.transactionRef}</span> for institutional reimbursement. In accordance with Academy Terms, tuition enrollments are final and non-refundable.
          </div>
        </div>

        {/* Actions (Hidden when printing/saving as PDF) */}
        {showActions && (
          <div className="flex flex-wrap items-center justify-end gap-3 pt-2 border-t border-slate-100 print:hidden">
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 font-bold text-xs cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                <span>Close</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0A192F] hover:bg-slate-800 text-white font-extrabold text-xs shadow-xs transition-colors cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5 text-amber-400" />
              <span>Print</span>
              <span className="text-slate-400">/</span>
              <Download className="w-3.5 h-3.5 text-amber-400" />
              <span>Save PDF</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
