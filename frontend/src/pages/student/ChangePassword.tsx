import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ShieldCheck, KeyRound, CheckCircle2, AlertCircle, ArrowLeft, LogOut } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { PasswordInput } from '../../components/common/PasswordInput';
import { PrimaryButton } from '../../components/common/PrimaryButton';
import { VatAnimatedLogo } from '../../components/common/VatAnimatedLogo';
import { api, sanitizeErrorMessage } from '../../lib/api';

export const ChangePasswordPage: React.FC = () => {
  const navigate = useNavigate();
  const { user, completeInitialPasswordChange, logout } = useAuth();

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSuccess, setIsSuccess] = useState(false);

  const hasMinLength = newPassword.length >= 8;
  const hasLetter = /[A-Za-z]/.test(newPassword);
  const hasNumber = /[0-9]/.test(newPassword);
  const differsFromTemp = Boolean(newPassword && currentPassword && newPassword.trim() !== currentPassword.trim());
  const passwordsMatch = Boolean(newPassword && newPassword === confirmPassword);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!currentPassword.trim()) {
      setError('Please enter the temporary password sent to your email.');
      return;
    }
    if (!hasMinLength) {
      setError('New password must be at least 8 characters long.');
      return;
    }
    if (!differsFromTemp) {
      setError('Your new password must be different from your temporary password.');
      return;
    }
    if (!passwordsMatch) {
      setError('New password and confirm password do not match.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await api.post<{ token?: string; user?: any }>('/auth/change-password', {
        currentPassword,
        newPassword,
      });

      const nextToken = res.data?.token;
      if (nextToken) {
        completeInitialPasswordChange(nextToken, res.data?.user);
      }
      setIsSuccess(true);
      const targetHome =
        res.data?.user?.role === 'ADMIN' || user?.role === 'ADMIN'
          ? '/admin/dashboard'
          : '/dashboard';
      setTimeout(() => {
        navigate(targetHome, { replace: true });
      }, 1200);
    } catch (err: any) {
      setError(sanitizeErrorMessage(err?.message, 'Could not update password. Please verify your temporary password.'));
      setIsSubmitting(false);
    }
  };

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-between font-sans">
      {/* Top Bar */}
      <header className="w-full bg-white border-b border-slate-200 px-4 sm:px-8 py-4">
        <div className="max-w-5xl mx-auto flex items-center justify-between gap-4">
          <div className="flex items-center space-x-3">
            <VatAnimatedLogo mode="orbit" size="sm" priority />
            <div>
              <p className="text-sm font-extrabold text-[#0A192F] leading-tight">Virtual Autopsy Global LMS</p>
              <p className="text-[11px] font-semibold text-amber-700">First-Login Security Setup</p>
            </div>
          </div>

          <div className="flex items-center space-x-2">
            <Link
              to={user?.role === 'ADMIN' ? '/admin/dashboard' : '/dashboard'}
              className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 inline-flex items-center space-x-1.5 transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to Dashboard</span>
            </Link>
            <button
              type="button"
              onClick={handleLogout}
              className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-bold text-slate-700 inline-flex items-center space-x-1.5 cursor-pointer transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Card */}
      <main className="flex-1 flex items-center justify-center p-4 sm:p-8">
        <div className="bg-white rounded-3xl max-w-md w-full p-6 sm:p-8 shadow-xl border border-slate-200/90 space-y-5">
          {isSuccess ? (
            <div className="py-8 text-center space-y-3 animate-fade-in">
              <div className="w-14 h-14 rounded-2xl bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-8 h-8" />
              </div>
              <h2 className="text-xl font-black text-[#0A192F]">Password Updated!</h2>
              <p className="text-xs text-slate-500 leading-relaxed">
                Your temporary password has been replaced cleanly. Redirecting you to your Student Dashboard...
              </p>
            </div>
          ) : (
            <>
              <div className="space-y-2">
                <span className="inline-flex items-center space-x-1.5 text-[10px] font-black uppercase tracking-widest bg-amber-50 text-amber-800 border border-amber-200 px-3 py-1 rounded-full">
                  <ShieldCheck className="w-3.5 h-3.5 text-amber-600" />
                  <span>Temporary Password Change</span>
                </span>
                <h1 className="text-2xl font-extrabold text-[#0A192F] tracking-tight">
                  Set Your New Password
                </h1>
                <p className="text-xs text-slate-500 leading-relaxed">
                  Signed in as <strong className="text-slate-800 font-mono">{user?.email}</strong> using a temporary password. Choose a permanent password to secure your account.
                </p>
              </div>

              {error && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl flex items-start space-x-2 text-xs text-rose-700 font-medium">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4" noValidate>
                <PasswordInput
                  label="Current Temporary Password"
                  required
                  showIcon
                  placeholder="Enter temporary password from email"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                />

                <PasswordInput
                  label="New Password"
                  required
                  showIcon
                  placeholder="Minimum 8 characters"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                />

                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 grid grid-cols-2 gap-1.5 text-[11px]">
                  <span className={`flex items-center gap-1 font-semibold ${hasMinLength ? 'text-emerald-700' : 'text-slate-400'}`}>
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    8+ characters
                  </span>
                  <span className={`flex items-center gap-1 font-semibold ${hasLetter && hasNumber ? 'text-emerald-700' : 'text-slate-400'}`}>
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    Letters &amp; numbers
                  </span>
                  <span className={`flex items-center gap-1 font-semibold ${differsFromTemp ? 'text-emerald-700' : 'text-slate-400'}`}>
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    Not temp password
                  </span>
                  <span className={`flex items-center gap-1 font-semibold ${passwordsMatch ? 'text-emerald-700' : 'text-slate-400'}`}>
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    Passwords match
                  </span>
                </div>

                <PasswordInput
                  label="Confirm New Password"
                  required
                  showIcon
                  placeholder="Re-enter your new password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                />

                <div className="pt-1">
                  <PrimaryButton type="submit" isLoading={isSubmitting}>
                    <KeyRound className="w-4 h-4 mr-1" />
                    <span>Save Permanent Password</span>
                  </PrimaryButton>
                </div>
              </form>
            </>
          )}
        </div>
      </main>
    </div>
  );
};
