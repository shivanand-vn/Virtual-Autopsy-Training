import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useRegistrationFlow } from '../../context/RegistrationFlowContext';
import { useAuth } from '../../context/AuthContext';
import { StepIndicator } from './StepIndicator';
import { FormInput } from '../common/FormInput';
import { SelectInput } from '../common/SelectInput';
import { PhoneInput } from '../common/PhoneInput';
import { FileUpload, MAX_FILE_SIZE, MAX_FILE_SIZE_ERROR } from '../common/FileUpload';
import { Checkbox } from '../common/Checkbox';
import { PrimaryButton } from '../common/PrimaryButton';
import { StatusBadge } from '../common/StatusBadge';
import { validateMobileNumber, getCountryIso, ALL_COUNTRIES } from '../../utils/phoneValidation';
import { api, sanitizeErrorMessage } from '../../lib/api';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Loader2,
  Mail,
  ShieldCheck,
} from 'lucide-react';
import type { RegistrationFormData, FormErrors } from '../../types/auth';
import type { CountryCode } from 'libphonenumber-js/max';

const COUNTRY_OPTIONS = ALL_COUNTRIES.map((c) => ({
  value: c.iso,
  label: c.label,
}));

const QUALIFICATION_OPTIONS = [
  { value: 'Medical Doctors', label: 'Medical Doctors' },
  { value: 'Forensic Medicine Faculty', label: 'Forensic Medicine Faculty' },
  { value: 'Forensic Medicine Residents', label: 'Forensic Medicine Residents' },
  { value: 'Forensic Pathologists', label: 'Forensic Pathologists' },
  { value: 'Radiologists', label: 'Radiologists' },
  { value: 'Radiology Residents', label: 'Radiology Residents' },
  { value: 'Radiographers', label: 'Radiographers' },
  { value: 'Law Enforcement', label: 'Law Enforcement' },
  { value: 'Others', label: 'Others' },
];

export interface RegistrationLoginPrefillState {
  prefillEmail?: string;
  fromRegistration?: boolean;
  registrationSuccessMessage?: string;
}

const REGISTRATION_SUCCESS_MESSAGE =
  'Registration successful! Your temporary password has been sent to your registered email address. Please check your email and log in.';

interface RegistrationFormProps {
  onFlipToLogin?: (loginState?: RegistrationLoginPrefillState) => void;
}

export const RegistrationForm: React.FC<RegistrationFormProps> = ({ onFlipToLogin }) => {
  const navigate = useNavigate();
  const { setAuthOverlay } = useAuth();
  const {
    step,
    setStep,
    registrationData,
    demoCredential,
    isCompletingRegistration,
    saveStep1AndContinue,
    completeRegistrationWithOtp,
    resetFlow,
  } = useRegistrationFlow();

  const [formData, setFormData] = useState<RegistrationFormData>(registrationData);
  const [errors, setErrors] = useState<FormErrors>({});
  const [isCheckingEmail, setIsCheckingEmail] = useState(false);
  const [isDuplicateAccount, setIsDuplicateAccount] = useState(false);
  const [accountError, setAccountError] = useState<string | null>(null);

  // Step 2: Email Confirmation & OTP Verification State
  const [confirmEmail, setConfirmEmail] = useState('');
  const [confirmEmailError, setConfirmEmailError] = useState<string | null>(null);
  const [isSendingOtp, setIsSendingOtp] = useState(false);
  const [isVerifyingOtp, setIsVerifyingOtp] = useState(false);
  const [otpSent, setOtpSent] = useState(false);
  const [otpDigits, setOtpDigits] = useState<string[]>(['', '', '', '', '', '']);
  const otpInputRefs = useRef<(HTMLInputElement | null)[]>([]);
  const [otpError, setOtpError] = useState<string | null>(null);
  const [otpSuccessMsg, setOtpSuccessMsg] = useState<string | null>(null);
  const [resendCooldown, setResendCooldown] = useState(0);

  // Sync local Step 1 form state if context updates
  useEffect(() => {
    setFormData(registrationData);
  }, [registrationData]);

  // Resend countdown timer
  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setInterval(() => {
      setResendCooldown((prev) => prev - 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [resendCooldown]);

  const validateStep1 = (): boolean => {
    const newErrors: FormErrors = {};

    if (!formData.fullName.trim()) {
      newErrors.fullName = 'Full Name is required.';
    }

    if (!formData.email.trim()) {
      newErrors.email = 'Email Address is required.';
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email)) {
      newErrors.email = 'Please enter a valid email address.';
    }

    if (!formData.country?.trim() && !formData.countryIso?.trim()) {
      newErrors.country = 'Please select your country.';
    }

    if (!formData.regNumber?.trim()) {
      newErrors.regNumber = 'Registration Number is required.';
    }

    const currentIso = (formData.countryIso as CountryCode) || getCountryIso(formData.countryCode, formData.countryIso);
    if (formData.phoneNumber.trim()) {
      const phoneValidation = validateMobileNumber(formData.phoneNumber, currentIso, formData.countryCode, formData.country);
      if (!phoneValidation.isValid) {
        newErrors.phoneNumber = phoneValidation.error || 'Please enter a valid mobile number for the selected country.';
      }
    }

    if (!formData.qualification) {
      newErrors.qualification = 'Please select your qualification.';
    }

    if (formData.qualification === 'Others' && !formData.qualificationOther?.trim()) {
      newErrors.qualificationOther = 'Please specify your profession or background.';
    }

    if (!formData.organization?.trim()) {
      formData.organization = 'Medical Institution';
    }

    if (!formData.cvFile) {
      newErrors.cvFile = 'CV or Proof of Registration PDF is required.';
    } else if (formData.cvFile.size > MAX_FILE_SIZE) {
      newErrors.cvFile = MAX_FILE_SIZE_ERROR;
    }

    if (!formData.consent) {
      newErrors.consent = 'Please confirm that you agree to the Privacy Policy and data processing terms before continuing.';
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleStep1Submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAccountError(null);
    setIsDuplicateAccount(false);

    if (!validateStep1()) {
      return;
    }

    setIsCheckingEmail(true);
    try {
      const res = await api.post('/auth/check-email', { email: formData.email.trim() });
      if (res.data?.exists) {
        const errorMsg = 'An account with this email address already exists. Please sign in instead.';
        setIsDuplicateAccount(true);
        setAccountError(errorMsg);
        setErrors((prev) => ({ ...prev, email: errorMsg }));
        return;
      }

      // Reset Step 2 transient states when transitioning from Step 1
      setConfirmEmail('');
      setConfirmEmailError(null);
      setOtpSent(false);
      setOtpDigits(['', '', '', '', '', '']);
      setOtpError(null);
      setOtpSuccessMsg(null);
      saveStep1AndContinue(formData);
    } catch (err: any) {
      if (
        err.status === 409 ||
        err.data?.errors?.exists ||
        err.data?.data?.exists ||
        err.message?.toLowerCase().includes('already exists')
      ) {
        const errorMsg = 'An account with this email address already exists. Please sign in instead.';
        setIsDuplicateAccount(true);
        setAccountError(errorMsg);
        setErrors((prev) => ({ ...prev, email: errorMsg }));
      } else {
        setIsDuplicateAccount(false);
        setAccountError(
          sanitizeErrorMessage(
            err.message,
            'Unable to continue at the moment. Please check your internet connection and try again.'
          )
        );
      }
    } finally {
      setIsCheckingEmail(false);
    }
  };

  const handleConfirmEmailChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setConfirmEmail(val);
    setOtpSent(false);
    setOtpDigits(['', '', '', '', '', '']);
    setOtpError(null);
    setOtpSuccessMsg(null);

    const step1Email = (registrationData.email || '').trim();
    if (val.trim() && step1Email && val.trim().toLowerCase() !== step1Email.toLowerCase()) {
      setConfirmEmailError('Email does not match the email entered in Personal Details.');
    } else {
      setConfirmEmailError(null);
    }
  };

  const handleSendOtp = async () => {
    const enteredEmail = confirmEmail.trim();
    const step1Email = (registrationData.email || '').trim();

    if (!enteredEmail) {
      setConfirmEmailError('Please type your email address to confirm.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(enteredEmail)) {
      setConfirmEmailError('Please enter a valid email address.');
      return;
    }
    if (step1Email && enteredEmail.toLowerCase() !== step1Email.toLowerCase()) {
      setConfirmEmailError('Please enter the exact same email address used in Personal Details.');
      return;
    }

    setIsSendingOtp(true);
    setOtpError(null);
    setOtpSuccessMsg(null);

    try {
      const res = await api.post('/auth/send-registration-otp', {
        email: enteredEmail,
        fullName: registrationData.fullName || 'Medical Candidate',
      });
      setOtpSent(true);
      setOtpDigits(['', '', '', '', '', '']);
      setResendCooldown(60);
      setOtpSuccessMsg(res.message || `A 6-digit verification OTP has been sent to ${enteredEmail}.`);
      setTimeout(() => {
        otpInputRefs.current[0]?.focus();
      }, 100);
    } catch (err: any) {
      setOtpError(sanitizeErrorMessage(err.message, 'Unable to send OTP code. Please try again.'));
    } finally {
      setIsSendingOtp(false);
    }
  };

  const handleVerifyAndComplete = async (codeToVerify?: string) => {
    const cleanOtp = (codeToVerify ?? otpDigits.join('')).trim();
    if (cleanOtp.length !== 6) {
      setOtpError('Please enter the complete 6-digit verification code.');
      return;
    }

    const enteredEmail = confirmEmail.trim();
    setIsVerifyingOtp(true);
    setOtpError(null);
    setOtpSuccessMsg(null);

    const otpTimer = setTimeout(() => {
      setAuthOverlay({ show: true, mode: 'scanner', title: 'Verifying email & creating account...' });
    }, 250);

    try {
      await api.post('/auth/verify-registration-otp', {
        email: enteredEmail,
        otp: cleanOtp,
      });

      const result = await completeRegistrationWithOtp(enteredEmail);
      if (!result.ok) {
        setOtpError(result.error || 'Could not create your account. Please try again.');
        return;
      }
      setConfirmEmailError(null);
      setOtpSuccessMsg(REGISTRATION_SUCCESS_MESSAGE);
    } catch (err: any) {
      const rawMessage = err?.message || '';
      if (rawMessage.includes('Too many invalid attempts') || err?.status === 429) {
        setOtpError('Too many invalid attempts. Please request a new verification code.');
      } else {
        setOtpError(sanitizeErrorMessage(err?.message, 'Invalid OTP. Please check the code and try again.'));
      }
    } finally {
      clearTimeout(otpTimer);
      setAuthOverlay(null);
      setIsVerifyingOtp(false);
    }
  };

  const handleDigitChange = (index: number, value: string) => {
    const cleaned = value.replace(/\D/g, '');
    if (!cleaned) {
      const updated = [...otpDigits];
      updated[index] = '';
      setOtpDigits(updated);
      setOtpError(null);
      return;
    }

    if (cleaned.length > 1) {
      const chars = cleaned.slice(0, 6).split('');
      const updated = [...otpDigits];
      chars.forEach((c, i) => {
        if (index + i < 6) updated[index + i] = c;
      });
      setOtpDigits(updated);
      setOtpError(null);
      const nextIdx = Math.min(index + chars.length, 5);
      otpInputRefs.current[nextIdx]?.focus();
      return;
    }

    const updated = [...otpDigits];
    updated[index] = cleaned;
    setOtpDigits(updated);
    setOtpError(null);

    if (index < 5 && cleaned) {
      otpInputRefs.current[index + 1]?.focus();
    }
  };

  const handleDigitKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace') {
      if (!otpDigits[index] && index > 0) {
        const updated = [...otpDigits];
        updated[index - 1] = '';
        setOtpDigits(updated);
        otpInputRefs.current[index - 1]?.focus();
      }
    } else if (e.key === 'ArrowLeft' && index > 0) {
      otpInputRefs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowRight' && index < 5) {
      otpInputRefs.current[index + 1]?.focus();
    }
  };

  const handleDigitPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    if (!pasted) return;
    const chars = pasted.split('');
    const newDigits = ['', '', '', '', '', ''];
    chars.forEach((c, i) => {
      newDigits[i] = c;
    });
    setOtpDigits(newDigits);
    setOtpError(null);
    const targetIdx = Math.min(chars.length, 5);
    otpInputRefs.current[targetIdx]?.focus();
  };

  const autoRedirectTimerRef = useRef<number | null>(null);

  const handleProceedToLogin = useCallback(() => {
    if (autoRedirectTimerRef.current !== null) {
      window.clearTimeout(autoRedirectTimerRef.current);
      autoRedirectTimerRef.current = null;
    }

    const loginState: RegistrationLoginPrefillState = {
      prefillEmail: demoCredential?.email || registrationData.email,
      fromRegistration: true,
      registrationSuccessMessage: REGISTRATION_SUCCESS_MESSAGE,
    };

    if (onFlipToLogin) {
      onFlipToLogin(loginState);
      // Defer flow reset until after the card finishes flipping to avoid Step 1 flash
      window.setTimeout(() => {
        resetFlow();
      }, 450);
    } else {
      resetFlow();
      navigate('/login', { state: loginState });
    }
  }, [demoCredential, registrationData.email, onFlipToLogin, resetFlow, navigate]);

  const isRegistrationDone = Boolean(demoCredential?.email);

  // Automatically flip / navigate to Login smoothly after successful OTP verification & registration
  useEffect(() => {
    if (!isRegistrationDone) return;
    autoRedirectTimerRef.current = window.setTimeout(() => {
      handleProceedToLogin();
    }, 1500);

    return () => {
      if (autoRedirectTimerRef.current !== null) {
        window.clearTimeout(autoRedirectTimerRef.current);
        autoRedirectTimerRef.current = null;
      }
    };
  }, [isRegistrationDone, handleProceedToLogin]);

  const handleCountryChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const selectedIso = e.target.value as CountryCode;
    const countryObj = ALL_COUNTRIES.find((c) => c.iso === selectedIso);
    const countryName = countryObj ? countryObj.name : selectedIso;
    const callingCode = countryObj ? countryObj.code : '+44';

    setFormData((prev) => ({
      ...prev,
      country: countryName,
      countryIso: selectedIso,
      countryCode: callingCode,
    }));

    setErrors((prev) => {
      const updated = { ...prev };
      delete updated.country;
      return updated;
    });

    if (formData.phoneNumber.trim()) {
      const validation = validateMobileNumber(formData.phoneNumber, selectedIso, callingCode, countryName);
      if (!validation.isValid) {
        setErrors((prev) => ({
          ...prev,
          phoneNumber: validation.error || `Please enter a valid mobile number for ${countryName}.`,
        }));
      } else {
        setErrors((prev) => {
          const updated = { ...prev };
          delete updated.phoneNumber;
          return updated;
        });
      }
    }
  };

  const handlePhoneNumberChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setFormData((prev) => ({ ...prev, phoneNumber: val }));

    const currentIso = (formData.countryIso as CountryCode) || getCountryIso(formData.countryCode, formData.countryIso);
    if (!val.trim()) {
      setErrors((prev) => {
        const updated = { ...prev };
        delete updated.phoneNumber;
        return updated;
      });
    } else if (errors.phoneNumber) {
      const validation = validateMobileNumber(val, currentIso, formData.countryCode, formData.country);
      if (validation.isValid) {
        setErrors((prev) => {
          const updated = { ...prev };
          delete updated.phoneNumber;
          return updated;
        });
      }
    }
  };

  const handlePhoneBlur = () => {
    if (formData.phoneNumber.trim()) {
      const currentIso = (formData.countryIso as CountryCode) || getCountryIso(formData.countryCode, formData.countryIso);
      const validation = validateMobileNumber(formData.phoneNumber, currentIso, formData.countryCode, formData.country);
      if (!validation.isValid) {
        setErrors((prev) => ({
          ...prev,
          phoneNumber: validation.error || `Please enter a valid mobile number for ${formData.country || 'the selected country'}.`,
        }));
      } else {
        setErrors((prev) => {
          const updated = { ...prev };
          delete updated.phoneNumber;
          return updated;
        });
      }
    }
  };

  return (
    <div className="bg-white rounded-2xl shadow-card-lg border border-slate-200/80 p-6 sm:p-8 lg:p-8 h-full min-h-full flex flex-col justify-between overflow-hidden">
      {/* Top Header */}
      <div className="shrink-0 pb-1.5 space-y-2">
        <div className="flex items-center justify-between gap-4">
          <StatusBadge>FREE PORTAL REGISTRATION</StatusBadge>
        </div>

        <StepIndicator currentStep={step} isCompleted={isRegistrationDone} />

        <div>
          <h2 className="text-2xl sm:text-3xl font-extrabold text-navy-950 tracking-tight">
            {isRegistrationDone
              ? 'Account Created'
              : step === 1
              ? 'Personal Details'
              : 'Confirm Email & Verify OTP'}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
            {isRegistrationDone
              ? REGISTRATION_SUCCESS_MESSAGE
              : step === 1
              ? 'Create your free account to access course introductions inside your Student Dashboard.'
              : 'Confirm your email address, enter the 6-digit OTP, and receive your temporary password.'}
          </p>
        </div>
      </div>

      {/* Account Error Banner */}
      {accountError && (
        <div className="mx-0 my-1 p-3 bg-red-50 border border-red-200 rounded-xl flex items-start gap-2.5 text-xs text-red-800 animate-fadeIn">
          <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
          <div className="flex-1">
            <span>{accountError} </span>
            {isDuplicateAccount &&
              (onFlipToLogin ? (
                <button
                  type="button"
                  onClick={() => onFlipToLogin()}
                  className="font-bold text-amber-600 underline hover:text-amber-700 ml-1 cursor-pointer"
                >
                  Please sign in instead.
                </button>
              ) : (
                <Link to="/login" className="font-bold text-amber-600 underline hover:text-amber-700 ml-1 cursor-pointer">
                  Please sign in instead.
                </Link>
              ))}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* STEP 1: PERSONAL DETAILS */}
      {/* ========================================================================= */}
      {step === 1 && !isRegistrationDone && (
        <form onSubmit={handleStep1Submit} className="flex-1 overflow-y-auto pr-1.5 space-y-3.5 custom-scrollbar my-1.5" noValidate>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            <FormInput
              label="Full Name"
              required
              placeholder="e.g. Dr. Alistair Vance"
              value={formData.fullName}
              onChange={(e) => setFormData({ ...formData, fullName: e.target.value })}
              error={errors.fullName}
            />

            <FormInput
              label="Email Address"
              type="email"
              required
              placeholder="name@example.com"
              value={formData.email}
              onChange={(e) => {
                setFormData({ ...formData, email: e.target.value });
                setAccountError(null);
                setIsDuplicateAccount(false);
                setErrors((prev) => {
                  const updated = { ...prev };
                  delete updated.email;
                  return updated;
                });
              }}
              error={errors.email}
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            <SelectInput
              label="Country"
              required
              placeholder="Select your country"
              options={COUNTRY_OPTIONS}
              value={formData.countryIso || ''}
              onChange={handleCountryChange}
              error={errors.country}
            />

            <FormInput
              label="Registration Number"
              required
              placeholder="Enter Your Medical Registration Number"
              className="placeholder:text-[10.5px] sm:placeholder:text-[11px] placeholder:tracking-tight"
              value={formData.regNumber || ''}
              onChange={(e) => {
                setFormData({ ...formData, regNumber: e.target.value });
                setErrors((prev) => {
                  const updated = { ...prev };
                  delete updated.regNumber;
                  return updated;
                });
              }}
              error={errors.regNumber}
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            <PhoneInput
              label="Mobile Number"
              required={false}
              countryCode={formData.countryCode}
              countryIso={formData.countryIso}
              countryName={formData.country}
              phoneNumber={formData.phoneNumber}
              onPhoneNumberChange={handlePhoneNumberChange}
              onBlur={handlePhoneBlur}
              error={errors.phoneNumber}
            />

            <SelectInput
              label="Qualification"
              required
              placeholder="Select your qualification"
              options={QUALIFICATION_OPTIONS}
              value={formData.qualification}
              onChange={(e) => {
                const val = e.target.value;
                setFormData({
                  ...formData,
                  qualification: val,
                  qualificationOther: val === 'Others' ? formData.qualificationOther : '',
                });
                setErrors((prev) => {
                  const updated = { ...prev };
                  delete updated.qualification;
                  return updated;
                });
              }}
              error={errors.qualification}
            />
          </div>

          {formData.qualification === 'Others' && (
            <FormInput
              label="Please specify"
              required
              placeholder="Enter your profession/background"
              value={formData.qualificationOther}
              onChange={(e) => setFormData({ ...formData, qualificationOther: e.target.value })}
              error={errors.qualificationOther}
            />
          )}

          <FileUpload
            label="Upload your CV"
            required
            selectedFile={formData.cvFile}
            onFileSelect={(file) => {
              if (file && file.size > MAX_FILE_SIZE) {
                setFormData((prev) => ({ ...prev, cvFile: null }));
                setErrors((prev) => ({ ...prev, cvFile: MAX_FILE_SIZE_ERROR }));
                return;
              }
              setFormData((prev) => ({ ...prev, cvFile: file }));
              if (file) {
                setErrors((prev) => {
                  const updated = { ...prev };
                  delete updated.cvFile;
                  return updated;
                });
              }
            }}
            error={errors.cvFile}
          />

          <div className="pt-0.5">
            <Checkbox
              id="consent"
              checked={formData.consent}
              onChange={(e) => {
                setFormData({ ...formData, consent: e.target.checked });
                if (e.target.checked) {
                  setErrors((prev) => {
                    const updated = { ...prev };
                    delete updated.consent;
                    return updated;
                  });
                }
              }}
              error={errors.consent}
              label={
                <span>
                  I agree to the{' '}
                  <Link
                    to="/register/privacy-policy"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-amber-600 font-bold hover:underline cursor-pointer focus:outline-none"
                  >
                    Privacy Policy
                  </Link>{' '}
                  and consent to the processing of my personal, contact, and qualification information for account creation, training access, and certification. <span className="text-red-500 font-bold">*</span>
                </span>
              }
            />
          </div>

          <div className="pt-2">
            <PrimaryButton type="submit" isLoading={isCheckingEmail}>
              Continue to Email Verification
            </PrimaryButton>
          </div>
        </form>
      )}

      {/* ========================================================================= */}
      {/* STEP 2: CONFIRM EMAIL & OTP VERIFICATION */}
      {/* ========================================================================= */}
      {step === 2 && !isRegistrationDone && (
        <div className="flex-1 overflow-y-auto pr-1.5 space-y-4 custom-scrollbar my-1.5">
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2 text-xs">
            <div className="min-w-0">
              <span className="text-slate-500 block text-[11px]">Registered Email from Step 1:</span>
              <span className="font-bold text-slate-900 truncate block">{registrationData.email}</span>
            </div>
            <button
              type="button"
              onClick={() => setStep(1)}
              className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 font-bold text-[11px] inline-flex items-center gap-1 cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Edit</span>
            </button>
          </div>

          <div className="space-y-2">
            <FormInput
              label="Confirm Email Address"
              type="email"
              required
              placeholder="Re-enter your email address to receive OTP"
              icon={Mail}
              value={confirmEmail}
              onChange={handleConfirmEmailChange}
              onPaste={(e) => {
                e.preventDefault();
                setConfirmEmailError('Please re-type your email address manually to confirm.');
              }}
              error={confirmEmailError || undefined}
            />

            <button
              type="button"
              onClick={handleSendOtp}
              disabled={isSendingOtp || !confirmEmail.trim() || Boolean(confirmEmailError) || resendCooldown > 0}
              className="w-full py-2.5 px-4 rounded-xl bg-[#0A192F] hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-500 text-white font-bold text-xs transition-all cursor-pointer inline-flex items-center justify-center gap-2"
            >
              {isSendingOtp && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>
                {resendCooldown > 0
                  ? `Resend OTP in ${resendCooldown}s`
                  : otpSent
                  ? 'Resend Verification OTP'
                  : 'Send Verification OTP'}
              </span>
            </button>
          </div>

          {otpSuccessMsg && !otpError && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl flex items-start gap-2 text-xs text-emerald-800">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <span>{otpSuccessMsg}</span>
            </div>
          )}

          {otpError && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl flex items-start gap-2 text-xs text-rose-700">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{otpError}</span>
            </div>
          )}

          {otpSent && (
            <div className="p-4 rounded-2xl bg-amber-50/70 border border-amber-200 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold text-[#0A192F] flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-amber-600" />
                  <span>Enter 6-Digit Email OTP</span>
                </span>
                <span className="text-[11px] font-medium text-slate-500">Valid for 10 mins</span>
              </div>

              <div className="grid grid-cols-6 gap-2">
                {otpDigits.map((digit, index) => (
                  <input
                    key={index}
                    ref={(el) => {
                      otpInputRefs.current[index] = el;
                    }}
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={digit}
                    onChange={(e) => handleDigitChange(index, e.target.value)}
                    onKeyDown={(e) => handleDigitKeyDown(index, e)}
                    onPaste={handleDigitPaste}
                    className="h-11 text-center text-base font-black font-mono bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-amber-500 text-[#0A192F]"
                  />
                ))}
              </div>

              <PrimaryButton
                type="button"
                onClick={() => handleVerifyAndComplete()}
                isLoading={isVerifyingOtp || isCompletingRegistration}
                disabled={otpDigits.join('').length !== 6 || isVerifyingOtp || isCompletingRegistration}
              >
                Verify OTP &amp; Create Account
              </PrimaryButton>
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* COMPLETION STATE: EMAIL NOTIFICATION + SMOOTH TRANSITION TO LOGIN */}
      {/* ========================================================================= */}
      {isRegistrationDone && demoCredential && (
        <div className="flex-1 flex flex-col justify-center space-y-4 my-2">
          <div className="p-5 rounded-2xl bg-emerald-50 border border-emerald-200 space-y-3">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-black text-emerald-950">Email Verified &amp; Account Activated</h3>
                <p className="text-xs text-emerald-900 font-medium leading-relaxed">
                  {REGISTRATION_SUCCESS_MESSAGE}
                </p>
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-white border border-emerald-200/80 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 font-semibold">Registered Email:</span>
                <span className="font-mono font-bold text-slate-900 truncate">{demoCredential.email}</span>
              </div>
            </div>

            <div className="flex items-center gap-2 text-[11px] text-emerald-800 font-medium">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-600 shrink-0" />
              <span>Redirecting you to the Login page...</span>
            </div>
          </div>

          <PrimaryButton type="button" onClick={handleProceedToLogin} showArrow>
            Go to Login
          </PrimaryButton>
        </div>
      )}

      {/* Bottom Footer Flip Link */}
      <div className="shrink-0 pt-2.5 border-t border-slate-100 text-center text-xs">
        <span className="text-slate-500">Already have an account? </span>
        {onFlipToLogin ? (
          <button
            type="button"
            onClick={() => onFlipToLogin()}
            className="font-bold text-amber-600 hover:text-amber-700 hover:underline transition-colors inline-flex items-center gap-1 cursor-pointer"
          >
            <span>Sign In</span>
            <span>→</span>
          </button>
        ) : (
          <Link
            to="/login"
            className="font-bold text-amber-600 hover:text-amber-700 hover:underline transition-colors inline-flex items-center gap-1"
          >
            <span>Sign In</span>
            <span>→</span>
          </Link>
        )}
      </div>
    </div>
  );
};
