import React from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CheckCircle,
  ShieldCheck,
  CreditCard,
  BookOpen,
} from 'lucide-react';
import { PrimaryButton } from '../common/PrimaryButton';

interface PaymentSuccessModalProps {
  email: string;
  transactionId: string;
  amount: string;
  courseName: string;
}

export const PaymentSuccessModal: React.FC<PaymentSuccessModalProps> = ({
  email,
  transactionId,
  amount,
  courseName,
}) => {
  const navigate = useNavigate();

  const handleContinueToLogin = () => {
    navigate('/login', {
      state: {
        prefillEmail: email,
        fromRegistration: true,
        registrationSuccessMessage:
          'Registration successful! Your temporary password has been sent to your registered email address. Please check your email and log in.',
      },
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 backdrop-blur-xs p-4 animate-in fade-in duration-200">
      <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 p-6 sm:p-8 max-w-md w-full space-y-4 text-center transform transition-all scale-100 max-h-[95vh] overflow-y-auto custom-scrollbar">
        {/* Success Icon */}
        <div className="w-14 h-14 bg-amber-100 border border-amber-300 text-amber-800 rounded-2xl flex items-center justify-center mx-auto shadow-sm">
          <CheckCircle className="w-8 h-8 text-amber-600" />
        </div>

        {/* Title */}
        <div className="space-y-1">
          <span className="inline-block text-[10px] font-extrabold uppercase tracking-wider bg-emerald-100 text-emerald-800 px-3 py-0.5 rounded-full">
            REGISTRATION & PAYMENT CONFIRMED
          </span>
          <h2 className="text-2xl font-black text-navy-950 tracking-tight">Welcome to the Academy!</h2>
          <p className="text-xs text-slate-600 leading-relaxed max-w-sm mx-auto">
            Registration successful! Your temporary password has been sent to your registered email address. Please check your email and log in.
          </p>
        </div>

        {/* Transaction Summary Card */}
        <div className="bg-slate-50 border border-slate-200/90 rounded-2xl p-3.5 text-xs text-left space-y-2">
          <div className="flex items-center justify-between pb-1.5 border-b border-slate-200/80">
            <span className="text-slate-500 flex items-center gap-1.5 font-bold text-[11px] uppercase tracking-wider">
              <BookOpen className="w-3.5 h-3.5 text-amber-600" />
              Course
            </span>
            <span className="font-extrabold text-navy-950 text-right max-w-[200px] truncate" title={courseName}>
              {courseName}
            </span>
          </div>

          <div className="flex items-center justify-between pb-1.5 border-b border-slate-200/80">
            <span className="text-slate-500 flex items-center gap-1.5 font-bold text-[11px] uppercase tracking-wider">
              <CreditCard className="w-3.5 h-3.5 text-amber-600" />
              Amount Paid
            </span>
            <span className="font-mono font-black text-amber-700 text-sm">{amount}</span>
          </div>

          <div className="flex items-center justify-between">
            <span className="text-slate-500 flex items-center gap-1.5 font-bold text-[11px] uppercase tracking-wider">
              <ShieldCheck className="w-3.5 h-3.5 text-amber-600" />
              Transaction ID
            </span>
            <span className="font-mono font-extrabold text-slate-900 bg-amber-100 text-amber-900 px-2 py-0.5 rounded-md text-[11px]">
              {transactionId}
            </span>
          </div>
        </div>

        {/* Primary CTA Button */}
        <div className="pt-1">
          <PrimaryButton onClick={handleContinueToLogin}>
            Continue to Login
          </PrimaryButton>
        </div>
      </div>
    </div>
  );
};
