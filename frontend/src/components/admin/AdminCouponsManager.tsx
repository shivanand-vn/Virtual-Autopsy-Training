import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  Check,
  CheckCircle2,
  Copy,
  Edit2,
  Lightbulb,
  Loader2,
  Power,
  RotateCcw,
  Sparkles,
  Tag,
  Ticket,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { api } from '../../lib/api';
import { useCourse } from '../../context/CourseContext';

interface CouponRedemptionItem {
  id: string;
  createdAt: string;
  user?: {
    id: string;
    fullName: string;
    email: string;
  } | null;
  payment?: {
    id: string;
    transactionRef: string;
    amount: string;
    status: string;
    paidAt?: string | null;
  } | null;
}

export interface AdminCouponRecord {
  id: string;
  code: string;
  description?: string | null;
  discountPercent: number;
  isActive: boolean;
  validFrom: string;
  validUntil?: string | null;
  maxUses?: number | null;
  usedCount: number;
  singleUsePerUser: boolean;
  courseId?: string | null;
  course?: {
    id: string;
    title: string;
    fee: number;
    currency: string;
  } | null;
  lifecycleStatus: 'ACTIVE' | 'PAUSED' | 'SCHEDULED' | 'EXPIRED' | 'DEPLETED';
  redemptions?: CouponRedemptionItem[];
  createdAt: string;
}

function toDatetimeLocalValue(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function formatDdMmYyyyFromLocal(localIso?: string | null): string {
  if (!localIso) return '';
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(localIso.trim());
  if (!match) {
    return formatDdMmYyyyFromLocal(toDatetimeLocalValue(localIso));
  }
  const [, yyyy, mm, dd, hhStr, minStr] = match;
  const hh24 = Number(hhStr);
  const period = hh24 >= 12 ? 'PM' : 'AM';
  const hh12 = String(hh24 % 12 || 12).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} ${hh12}:${minStr} ${period}`;
}

function formatDdMmYyyyDisplay(iso?: string | null): string {
  if (!iso) return '';
  return formatDdMmYyyyFromLocal(toDatetimeLocalValue(iso));
}

function parseDdMmYyyyToLocal(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return '';
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[\s,]+(\d{1,2}):(\d{2})(?:\s*(AM|PM))?)?$/i.exec(
    trimmed
  );
  if (!match) return null;

  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  let hour = match[4] !== undefined ? Number(match[4]) : 0;
  const minute = match[5] !== undefined ? Number(match[5]) : 0;
  const meridiem = match[6]?.toUpperCase();

  if (month < 1 || month > 12 || day < 1 || day > 31 || minute < 0 || minute > 59) {
    return null;
  }

  if (meridiem) {
    if (hour < 1 || hour > 12) return null;
    if (meridiem === 'AM') {
      hour = hour === 12 ? 0 : hour;
    } else {
      hour = hour === 12 ? 12 : hour + 12;
    }
  } else if (hour < 0 || hour > 23) {
    return null;
  }

  const probe = new Date(year, month - 1, day, hour, minute, 0, 0);
  if (
    probe.getFullYear() !== year ||
    probe.getMonth() !== month - 1 ||
    probe.getDate() !== day
  ) {
    return null;
  }

  const pad = (n: number) => String(n).padStart(2, '0');
  return `${year}-${pad(month)}-${pad(day)}T${pad(hour)}:${pad(minute)}`;
}

interface DdMmYyyyDateTimeInputProps {
  value: string;
  onChange: (nextLocalIso: string) => void;
  disabled?: boolean;
  placeholder?: string;
}

const DdMmYyyyDateTimeInput: React.FC<DdMmYyyyDateTimeInputProps> = ({
  value,
  onChange,
  disabled = false,
  placeholder = 'dd/mm/yyyy hh:mm AM/PM',
}) => {
  const pickerRef = useRef<HTMLInputElement | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [draftText, setDraftText] = useState('');
  const [formatError, setFormatError] = useState(false);

  const displayedValue = isEditing ? draftText : formatDdMmYyyyFromLocal(value);

  const handleFocus = () => {
    setIsEditing(true);
    setDraftText(formatDdMmYyyyFromLocal(value));
    setFormatError(false);
  };

  const handleTextChange = (raw: string) => {
    setDraftText(raw);
    if (!raw.trim()) {
      setFormatError(false);
      onChange('');
      return;
    }
    const parsed = parseDdMmYyyyToLocal(raw);
    if (parsed) {
      setFormatError(false);
      onChange(parsed);
    }
  };

  const handleBlur = () => {
    if (!draftText.trim()) {
      setFormatError(false);
      setIsEditing(false);
      onChange('');
      return;
    }
    const parsed = parseDdMmYyyyToLocal(draftText);
    if (parsed) {
      setFormatError(false);
      onChange(parsed);
      setIsEditing(false);
    } else {
      setFormatError(true);
    }
  };

  const openNativePicker = () => {
    if (disabled || !pickerRef.current) return;
    setIsEditing(false);
    setFormatError(false);
    const el = pickerRef.current as HTMLInputElement & { showPicker?: () => void };
    if (typeof el.showPicker === 'function') {
      try {
        el.showPicker();
        return;
      } catch {
        // Fallback below if browser restricts showPicker
      }
    }
    el.focus();
    el.click();
  };

  return (
    <div className="relative">
      <input
        type="text"
        disabled={disabled}
        value={displayedValue}
        onFocus={handleFocus}
        onChange={(e) => handleTextChange(e.target.value)}
        onBlur={handleBlur}
        placeholder={placeholder}
        className={`w-full pl-3 pr-9 py-2 bg-slate-50 border rounded-xl text-slate-800 disabled:opacity-40 focus:outline-none focus:ring-2 ${
          formatError
            ? 'border-rose-400 focus:ring-rose-300'
            : 'border-slate-200 focus:ring-amber-400'
        }`}
      />
      <button
        type="button"
        disabled={disabled}
        onClick={openNativePicker}
        title="Pick date & time"
        className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-lg text-slate-500 hover:text-amber-700 hover:bg-amber-50 disabled:opacity-40 cursor-pointer"
      >
        <Calendar className="w-3.5 h-3.5" />
      </button>
      <input
        ref={pickerRef}
        type="datetime-local"
        tabIndex={-1}
        aria-hidden="true"
        disabled={disabled}
        value={value}
        onChange={(e) => {
          setIsEditing(false);
          setFormatError(false);
          onChange(e.target.value);
        }}
        className="absolute right-2 bottom-0 w-px h-px opacity-0 pointer-events-none"
      />
      {formatError && (
        <p className="text-[10px] font-semibold text-rose-600 mt-1">
          Enter format as dd/mm/yyyy hh:mm AM/PM (e.g. 25/12/2026 11:45 PM)
        </p>
      )}
    </div>
  );
};

function getLifecycleBadgeClass(status: AdminCouponRecord['lifecycleStatus']): string {
  switch (status) {
    case 'ACTIVE':
      return 'bg-emerald-100 text-emerald-800 border-emerald-200';
    case 'SCHEDULED':
      return 'bg-sky-100 text-sky-800 border-sky-200';
    case 'EXPIRED':
      return 'bg-rose-100 text-rose-800 border-rose-200';
    case 'DEPLETED':
      return 'bg-slate-200 text-slate-700 border-slate-300';
    case 'PAUSED':
    default:
      return 'bg-amber-100 text-amber-800 border-amber-200';
  }
}

export const AdminCouponsManager: React.FC = () => {
  const { courses } = useCourse();

  const [coupons, setCoupons] = useState<AdminCouponRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const formCardRef = useRef<HTMLDivElement | null>(null);

  // Inline Create/Edit Form State
  const [editingCoupon, setEditingCoupon] = useState<AdminCouponRecord | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);

  const [code, setCode] = useState('');
  const [description, setDescription] = useState('');
  const [discountPercent, setDiscountPercent] = useState('20');
  const [courseId, setCourseId] = useState('');
  const [validFrom, setValidFrom] = useState(() => toDatetimeLocalValue(new Date().toISOString()));
  const [validUntil, setValidUntil] = useState(() =>
    toDatetimeLocalValue(new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString())
  );
  const [noExpiry, setNoExpiry] = useState(false);
  const [unlimitedUses, setUnlimitedUses] = useState(false);
  const [maxUses, setMaxUses] = useState('1');
  const [singleUsePerUser, setSingleUsePerUser] = useState(true);
  const [isActive, setIsActive] = useState(true);

  // Redemptions, Toggle & Delete Modals
  const [viewingRedemptionsFor, setViewingRedemptionsFor] = useState<AdminCouponRecord | null>(null);
  const [togglingCouponId, setTogglingCouponId] = useState<string | null>(null);
  const [deletingCoupon, setDeletingCoupon] = useState<AdminCouponRecord | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);

  const fetchCoupons = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get<{ coupons: AdminCouponRecord[] }>('/payments/admin/coupons');
      setCoupons(res.data?.coupons || []);
    } catch (err: any) {
      setError(err?.message || 'Failed to load coupon codes.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchCoupons();
  }, []);

  const resetFormToCreate = (keepFeedback = false) => {
    const now = new Date();
    const defaultEnd = new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000);
    setEditingCoupon(null);
    setFormError(null);
    if (!keepFeedback) setFormSuccess(null);
    setCode('');
    setDescription('');
    setDiscountPercent('20');
    setCourseId('');
    setValidFrom(toDatetimeLocalValue(now.toISOString()));
    setValidUntil(toDatetimeLocalValue(defaultEnd.toISOString()));
    setNoExpiry(false);
    setUnlimitedUses(false);
    setMaxUses('1');
    setSingleUsePerUser(true);
    setIsActive(true);
  };

  const startEditCoupon = (coupon: AdminCouponRecord) => {
    setEditingCoupon(coupon);
    setFormError(null);
    setFormSuccess(null);
    setCode(coupon.code);
    setDescription(coupon.description || '');
    setDiscountPercent(String(coupon.discountPercent));
    setCourseId(coupon.courseId || '');
    setValidFrom(toDatetimeLocalValue(coupon.validFrom));
    setNoExpiry(!coupon.validUntil);
    setValidUntil(toDatetimeLocalValue(coupon.validUntil));
    setUnlimitedUses(coupon.maxUses === null || coupon.maxUses === undefined);
    setMaxUses(coupon.maxUses ? String(coupon.maxUses) : '1');
    setSingleUsePerUser(coupon.singleUsePerUser);
    setIsActive(coupon.isActive);
    formCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleGenerateCode = (prefix = 'VA') => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let random = '';
    for (let i = 0; i < 6; i++) {
      random += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    setCode(`${prefix}-${random}`);
  };

  const applyExpiryOffsetDays = (days: number) => {
    const base = validFrom ? new Date(validFrom) : new Date();
    const startMs = Number.isNaN(base.getTime()) ? Date.now() : base.getTime();
    setNoExpiry(false);
    setValidUntil(toDatetimeLocalValue(new Date(startMs + days * 24 * 60 * 60 * 1000).toISOString()));
  };

  const applySuggestedPreset = (preset: {
    prefix: string;
    pct: string;
    days: number;
    maxUses: string | null;
    singleUse: boolean;
    note: string;
  }) => {
    handleGenerateCode(preset.prefix);
    setDiscountPercent(preset.pct);
    applyExpiryOffsetDays(preset.days);
    if (preset.maxUses === null) {
      setUnlimitedUses(true);
    } else {
      setUnlimitedUses(false);
      setMaxUses(preset.maxUses);
    }
    setSingleUsePerUser(preset.singleUse);
    setIsActive(true);
    setDescription(preset.note);
  };

  const couponGuidance = useMemo(() => {
    const pct = Math.min(100, Math.max(0, Number(discountPercent) || 0));
    const previewCourse =
      (courseId ? courses.find((c) => c.id === courseId) : courses[0]) || null;
    const baseFee = previewCourse?.fee !== undefined ? Number(previewCourse.fee) : 750;
    const cur = (previewCourse?.currency || 'GBP').toUpperCase();
    const sym = cur === 'USD' ? '$' : cur === 'EUR' ? '€' : '£';
    const discountAmt = (baseFee * pct) / 100;
    const finalAmt = Math.max(0, baseFee - discountAmt);
    const minCharge = cur === 'GBP' ? 0.3 : 0.5;

    const tips: Array<{ level: 'info' | 'warn'; text: string }> = [];

    if (pct === 100) {
      tips.push({
        level: 'info',
        text: '100% Waiver: Students bypass Stripe Checkout and unlock immediately (£0.00 due). Recommend Max Redemptions = 1 and a short expiry.',
      });
    } else if (pct > 0 && finalAmt > 0 && finalAmt < minCharge) {
      tips.push({
        level: 'warn',
        text: `Payable balance (${sym}${finalAmt.toFixed(2)}) is below Stripe's minimum (${sym}${minCharge.toFixed(2)}). Choose 100% or lower the discount.`,
      });
    }

    const trimmedCode = code.trim();
    if (trimmedCode.length > 0 && trimmedCode.length < 6) {
      tips.push({
        level: 'warn',
        text: `Short codes like "${trimmedCode}" are easy to guess. Use Generate for a private random code before sharing.`,
      });
    }

    if (noExpiry && unlimitedUses) {
      tips.push({
        level: 'warn',
        text: 'Unlimited Uses + No Expiry keeps this discount open indefinitely. Add a Max Redemptions cap or Valid Until date if sharing privately.',
      });
    } else if (!unlimitedUses && Number(maxUses) === 1) {
      tips.push({
        level: 'info',
        text: 'Private 1-Use Code: Locks automatically once 1 completed enrollment uses it (abandoned checkouts do not consume the use).',
      });
    }

    if (!singleUsePerUser) {
      tips.push({
        level: 'info',
        text: 'Multiple per student enabled: the same student can apply this code across more than one course.',
      });
    }

    return {
      courseLabel: previewCourse
        ? `${previewCourse.title || previewCourse.name}${!courseId ? ' (sample preview)' : ''}`
        : 'Default Course Fee',
      originalStr: `${sym}${baseFee.toFixed(2)}`,
      discountStr: `${sym}${discountAmt.toFixed(2)}`,
      finalStr: `${sym}${finalAmt.toFixed(2)}`,
      pct,
      tips,
    };
  }, [code, courseId, courses, discountPercent, maxUses, noExpiry, singleUsePerUser, unlimitedUses]);

  const handleSaveCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    setFormSuccess(null);

    const normalizedCode = code.trim().toUpperCase();
    const payload = {
      code: normalizedCode,
      description: description.trim() || null,
      discountPercent: Number(discountPercent),
      courseId: courseId || null,
      validFrom: validFrom ? new Date(validFrom).toISOString() : null,
      validUntil: noExpiry || !validUntil ? null : new Date(validUntil).toISOString(),
      maxUses: unlimitedUses ? null : Number(maxUses),
      singleUsePerUser,
      isActive,
    };

    try {
      if (editingCoupon) {
        await api.patch(`/payments/admin/coupons/${editingCoupon.id}`, payload);
        setFormSuccess(`Coupon ${normalizedCode} updated successfully.`);
      } else {
        await api.post('/payments/admin/coupons', payload);
        setFormSuccess(`Coupon ${normalizedCode} created and ready to share.`);
      }
      resetFormToCreate(true);
      await fetchCoupons();
    } catch (err: any) {
      setFormError(err?.message || 'Unable to save coupon code.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (coupon: AdminCouponRecord) => {
    if (togglingCouponId) return;
    setTogglingCouponId(coupon.id);
    setError(null);
    try {
      const res = await api.patch<{ coupon?: AdminCouponRecord }>(
        `/payments/admin/coupons/${coupon.id}`,
        { isActive: !coupon.isActive }
      );
      const updated = res.data?.coupon;
      if (updated) {
        setCoupons((prev) =>
          prev.map((item) => (item.id === coupon.id ? { ...item, ...updated } : item))
        );
      } else {
        await fetchCoupons();
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to update coupon status.');
    } finally {
      setTogglingCouponId(null);
    }
  };

  const confirmDelete = async () => {
    if (!deletingCoupon) return;
    setDeletingBusy(true);
    try {
      await api.delete(`/payments/admin/coupons/${deletingCoupon.id}`);
      setDeletingCoupon(null);
      await fetchCoupons();
    } catch (err: any) {
      setError(err?.message || 'Failed to delete coupon.');
    } finally {
      setDeletingBusy(false);
    }
  };

  const handleCopyCode = async (coupon: AdminCouponRecord) => {
    try {
      await navigator.clipboard.writeText(coupon.code);
      setCopiedId(coupon.id);
      window.setTimeout(() => setCopiedId((prev) => (prev === coupon.id ? null : prev)), 1800);
    } catch {
      // Ignore clipboard failure on insecure context
    }
  };

  return (
    <div className="space-y-5">
      {/* Inline Create / Edit Coupon Form (Same Page) */}
      <div
        ref={formCardRef}
        className="bg-white rounded-3xl border border-slate-200/80 shadow-xs overflow-hidden"
      >
        <div className="bg-[#0A192F] px-6 py-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Ticket className="w-5 h-5 text-amber-400" />
            <div>
              <h3 className="text-base font-extrabold text-white">
                {editingCoupon ? `Edit Coupon (${editingCoupon.code})` : 'Create Discount Coupon'}
              </h3>
              <p className="text-[11px] text-slate-300">
                Create shareable discount codes with validity windows and usage caps — only recipients with the code receive the discount.
              </p>
            </div>
          </div>

          {editingCoupon ? (
            <button
              type="button"
              onClick={() => resetFormToCreate(false)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold transition-colors cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>Cancel Edit</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => resetFormToCreate(false)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5 text-amber-400" />
              <span>Reset Form</span>
            </button>
          )}
        </div>

        <form onSubmit={handleSaveCoupon} className="p-6 space-y-4 text-xs">
          {formError && (
            <div className="bg-rose-50 border border-rose-200 text-rose-800 px-3.5 py-2.5 rounded-xl font-semibold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          {formSuccess && (
            <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 px-3.5 py-2.5 rounded-xl font-semibold flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{formSuccess}</span>
            </div>
          )}

          {!editingCoupon && (
            <div className="bg-amber-50/70 border border-amber-200/80 rounded-2xl p-3.5 space-y-2">
              <div className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-amber-900">
                <Sparkles className="w-3.5 h-3.5 text-amber-600" />
                <span>Recommended Quick Presets</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                {[
                  {
                    label: '1-on-1 Candidate (20% • 1 Use)',
                    prefix: 'VA-PRIV',
                    pct: '20',
                    days: 14,
                    maxUses: '1',
                    singleUse: true,
                    note: 'Private 20% single-candidate discount',
                  },
                  {
                    label: 'VIP / Faculty Waiver (100% • 1 Use)',
                    prefix: 'VA-VIP',
                    pct: '100',
                    days: 7,
                    maxUses: '1',
                    singleUse: true,
                    note: '100% scholarship / faculty tuition waiver',
                  },
                  {
                    label: 'NHS / Partner Cohort (15% • 30d)',
                    prefix: 'VA-NHS',
                    pct: '15',
                    days: 30,
                    maxUses: '25',
                    singleUse: true,
                    note: 'Partner / fellowship cohort discount',
                  },
                  {
                    label: 'Launch Flash Offer (25% • 7d)',
                    prefix: 'VA-LAUNCH',
                    pct: '25',
                    days: 7,
                    maxUses: '15',
                    singleUse: true,
                    note: 'Limited 7-day launch promotion',
                  },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => applySuggestedPreset(preset)}
                    className="text-left px-3 py-2 rounded-xl bg-white hover:bg-amber-100/70 border border-amber-200/80 text-[11px] font-bold text-slate-800 transition-colors cursor-pointer"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block font-bold text-slate-700 mb-1">Coupon Code *</label>
              <div className="flex gap-2">
                <input
                  type="text"
                  required
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                  placeholder="e.g. FELLOW20"
                  className="flex-1 px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-mono font-bold uppercase text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-400"
                />
                <button
                  type="button"
                  onClick={() => handleGenerateCode()}
                  className="px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 font-bold text-slate-700 cursor-pointer whitespace-nowrap"
                >
                  Generate
                </button>
              </div>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Discount Percentage (%) *</label>
              <input
                type="number"
                required
                min={1}
                max={100}
                value={discountPercent}
                onChange={(e) => setDiscountPercent(e.target.value)}
                className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-400"
              />
              <div className="flex gap-1.5 mt-1.5">
                {['10', '20', '50', '100'].map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => setDiscountPercent(pct)}
                    className="px-2 py-0.5 rounded-lg bg-slate-100 hover:bg-amber-100 text-[10px] font-bold text-slate-700 cursor-pointer"
                  >
                    {pct}%
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Target Course</label>
              <select
                value={courseId}
                onChange={(e) => setCourseId(e.target.value)}
                className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-400"
              >
                <option value="">All Published Courses</option>
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title || c.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block font-bold text-slate-700 mb-1">Valid From</label>
              <DdMmYyyyDateTimeInput
                value={validFrom}
                onChange={setValidFrom}
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="font-bold text-slate-700">Valid Until</label>
                <label className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={noExpiry}
                    onChange={(e) => setNoExpiry(e.target.checked)}
                  />
                  <span>No Expiry</span>
                </label>
              </div>
              <DdMmYyyyDateTimeInput
                disabled={noExpiry}
                value={noExpiry ? '' : validUntil}
                onChange={setValidUntil}
              />
              <div className="flex gap-1.5 mt-1.5">
                {[
                  { label: '+24h', days: 1 },
                  { label: '+7d', days: 7 },
                  { label: '+14d', days: 14 },
                  { label: '+30d', days: 30 },
                ].map((opt) => (
                  <button
                    key={opt.label}
                    type="button"
                    onClick={() => applyExpiryOffsetDays(opt.days)}
                    className="px-2 py-0.5 rounded-lg bg-slate-100 hover:bg-amber-100 text-[10px] font-bold text-slate-700 cursor-pointer"
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="font-bold text-slate-700">Max Redemptions</label>
                <label className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={unlimitedUses}
                    onChange={(e) => setUnlimitedUses(e.target.checked)}
                  />
                  <span>Unlimited</span>
                </label>
              </div>
              <input
                type="number"
                min={1}
                disabled={unlimitedUses}
                value={unlimitedUses ? '' : maxUses}
                onChange={(e) => setMaxUses(e.target.value)}
                placeholder="e.g. 1"
                className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-800 disabled:opacity-40"
              />
              <div className="flex gap-1.5 mt-1.5">
                {[
                  { label: '1 (Private)', val: '1' },
                  { label: '5', val: '5' },
                  { label: '25', val: '25' },
                  { label: '50', val: '50' },
                ].map((cap) => (
                  <button
                    key={cap.label}
                    type="button"
                    onClick={() => {
                      setUnlimitedUses(false);
                      setMaxUses(cap.val);
                    }}
                    className="px-2 py-0.5 rounded-lg bg-slate-100 hover:bg-amber-100 text-[10px] font-bold text-slate-700 cursor-pointer"
                  >
                    {cap.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
            <div className="md:col-span-2">
              <label className="block font-bold text-slate-700 mb-1">Internal Note / Recipient (Optional)</label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="e.g. Shared with Dr. Jane Doe / NHS Fellowship Cohort"
                className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-slate-800"
              />
            </div>

            <div className="flex flex-wrap items-center gap-4 pb-2">
              <label className="inline-flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={singleUsePerUser}
                  onChange={(e) => setSingleUsePerUser(e.target.checked)}
                />
                <span>1 use per student</span>
              </label>
              <label className="inline-flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                />
                <span>Active</span>
              </label>
            </div>
          </div>

          {/* Live Price Impact & Smart Admin Suggestions */}
          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200/80">
              <span className="text-[11px] font-bold text-slate-500 truncate" title={couponGuidance.courseLabel}>
                {couponGuidance.courseLabel}
              </span>
              <div className="text-[11px] font-mono shrink-0">
                <span className="text-slate-400 line-through mr-1.5">{couponGuidance.originalStr}</span>
                <span className="font-black text-emerald-700">
                  Student pays {couponGuidance.finalStr}
                </span>
                <span className="text-slate-500 ml-1">(-{couponGuidance.discountStr})</span>
              </div>
            </div>

            {couponGuidance.tips.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {couponGuidance.tips.map((tip, idx) => (
                  <div
                    key={idx}
                    className={`flex items-start gap-2 rounded-xl px-2.5 py-2 text-[11px] leading-snug ${
                      tip.level === 'warn'
                        ? 'bg-amber-50 border border-amber-200 text-amber-900'
                        : 'bg-sky-50 border border-sky-200 text-sky-900'
                    }`}
                  >
                    <Lightbulb
                      className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${
                        tip.level === 'warn' ? 'text-amber-600' : 'text-sky-600'
                      }`}
                    />
                    <span>{tip.text}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            {editingCoupon && (
              <button
                type="button"
                onClick={() => resetFormToCreate(false)}
                className="px-4 py-2.5 rounded-xl border border-slate-200 text-slate-600 font-bold hover:bg-slate-50 cursor-pointer"
              >
                Cancel Edit
              </button>
            )}
            <button
              type="submit"
              disabled={saving}
              className="px-6 py-2.5 rounded-2xl bg-gradient-to-r from-[#FDB813] to-[#F5A623] hover:from-[#F5A623] hover:to-[#E0951C] disabled:opacity-60 text-[#0A192F] font-extrabold shadow-xs cursor-pointer"
            >
              {saving ? 'Saving...' : editingCoupon ? 'Update Coupon' : 'Create Coupon Code'}
            </button>
          </div>
        </form>
      </div>

      {error && (
        <div className="bg-rose-50 border border-rose-200 text-rose-800 p-4 rounded-2xl text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Coupons List */}
      <div className="bg-white rounded-3xl border border-slate-200/80 shadow-xs overflow-hidden">
        {loading ? (
          <div className="py-12 text-center text-slate-400 text-xs font-semibold flex flex-col items-center gap-2">
            <Loader2 className="w-6 h-6 animate-spin text-amber-600" />
            <span>Loading discount coupons...</span>
          </div>
        ) : coupons.length === 0 ? (
          <div className="py-12 text-center space-y-3 px-4">
            <Tag className="w-8 h-8 text-amber-500 mx-auto" />
            <h4 className="text-sm font-extrabold text-slate-800">No Coupon Codes Created Yet</h4>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Create your first discount code above to share private cohort or fellowship discounts with selected candidates.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-400 uppercase text-[10px] tracking-wider">
                  <th className="py-3.5 px-4 font-bold">CODE</th>
                  <th className="py-3.5 px-4 font-bold">DISCOUNT</th>
                  <th className="py-3.5 px-4 font-bold">COURSE SCOPE</th>
                  <th className="py-3.5 px-4 font-bold">VALIDITY WINDOW</th>
                  <th className="py-3.5 px-4 font-bold text-center">USES</th>
                  <th className="py-3.5 px-4 font-bold text-center">STATUS</th>
                  <th className="py-3.5 px-4 font-bold text-right">ACTIONS</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {coupons.map((c) => {
                  const startStr = formatDdMmYyyyDisplay(c.validFrom);
                  const endStr = c.validUntil
                    ? formatDdMmYyyyDisplay(c.validUntil)
                    : 'No Expiry';
                  return (
                    <tr key={c.id} className="hover:bg-amber-50/20 transition-colors">
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-black text-slate-900 bg-slate-100 px-2.5 py-1 rounded-lg border border-slate-200">
                            {c.code}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleCopyCode(c)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-amber-700 hover:bg-amber-50 transition-colors cursor-pointer"
                            title="Copy coupon code"
                          >
                            {copiedId === c.id ? (
                              <Check className="w-3.5 h-3.5 text-emerald-600" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                        {c.description && (
                          <div className="text-[11px] text-slate-500 mt-1 max-w-xs truncate" title={c.description}>
                            {c.description}
                          </div>
                        )}
                      </td>

                      <td className="py-3.5 px-4 font-black text-amber-700 text-sm">
                        {c.discountPercent}% OFF
                      </td>

                      <td className="py-3.5 px-4 text-slate-700 font-semibold max-w-[180px]">
                        <div className="truncate" title={c.course?.title || 'All Published Courses'}>
                          {c.course?.title || 'All Published Courses'}
                        </div>
                        <div className="text-[10px] text-slate-400 font-normal">
                          {c.singleUsePerUser ? '1 use per student' : 'Multiple per student'}
                        </div>
                      </td>

                      <td className="py-3.5 px-4 text-[11px] text-slate-600">
                        <div>From: {startStr}</div>
                        <div className="font-semibold text-slate-800">Until: {endStr}</div>
                      </td>

                      <td className="py-3.5 px-4 text-center">
                        <button
                          type="button"
                          onClick={() => setViewingRedemptionsFor(c)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-slate-100 hover:bg-amber-50 text-slate-800 font-mono font-bold text-xs cursor-pointer transition-colors"
                          title="Inspect redemptions"
                        >
                          <Users className="w-3 h-3 text-amber-600" />
                          <span>
                            {c.usedCount} / {c.maxUses ?? '∞'}
                          </span>
                        </button>
                      </td>

                      <td className="py-3.5 px-4 text-center">
                        <span
                          className={`inline-flex items-center px-2.5 py-1 rounded-full text-[10px] font-extrabold uppercase tracking-wider border ${getLifecycleBadgeClass(
                            c.lifecycleStatus
                          )}`}
                        >
                          {c.lifecycleStatus}
                        </span>
                      </td>

                      <td className="py-3.5 px-4 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleToggleActive(c)}
                            disabled={togglingCouponId === c.id}
                            className={`p-1.5 rounded-xl border transition-all ${
                              togglingCouponId === c.id
                                ? 'border-amber-400 bg-amber-50 text-amber-600 cursor-wait'
                                : c.isActive
                                ? 'border-emerald-500 bg-transparent text-emerald-600 hover:bg-rose-600 hover:border-rose-600 hover:text-white cursor-pointer'
                                : 'border-rose-500 bg-transparent text-rose-600 hover:bg-emerald-600 hover:border-emerald-600 hover:text-white cursor-pointer'
                            }`}
                            title={
                              togglingCouponId === c.id
                                ? 'Updating status...'
                                : c.isActive
                                ? 'Pause coupon'
                                : 'Activate coupon'
                            }
                          >
                            {togglingCouponId === c.id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Power className="w-3.5 h-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => startEditCoupon(c)}
                            className="p-1.5 rounded-xl border border-slate-200 bg-white text-slate-600 hover:text-amber-700 hover:border-amber-300 transition-colors cursor-pointer"
                            title="Edit coupon"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeletingCoupon(c)}
                            className="p-1.5 rounded-xl border border-slate-200 bg-white text-slate-500 hover:text-rose-600 hover:border-rose-300 transition-colors cursor-pointer"
                            title="Delete coupon"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Redemptions Modal */}
      {viewingRedemptionsFor && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl w-full max-w-md shadow-2xl border border-slate-200 overflow-hidden">
            <div className="bg-[#0A192F] px-6 py-4 flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-white">
                Redemptions for {viewingRedemptionsFor.code}
              </h3>
              <button
                type="button"
                onClick={() => setViewingRedemptionsFor(null)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 max-h-80 overflow-y-auto space-y-2.5 text-xs">
              {!viewingRedemptionsFor.redemptions || viewingRedemptionsFor.redemptions.length === 0 ? (
                <p className="text-center text-slate-500 py-6">
                  No students have redeemed this coupon yet.
                </p>
              ) : (
                viewingRedemptionsFor.redemptions.map((r) => (
                  <div
                    key={r.id}
                    className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-slate-900 truncate">
                        {r.user?.fullName || 'Student'}
                      </div>
                      <div className="text-[11px] font-mono text-slate-500 truncate">
                        {r.user?.email || 'N/A'}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-mono font-bold text-amber-700">
                        {r.payment?.amount || ''}
                      </div>
                      <div className="text-[10px] font-mono text-slate-400">
                        {r.payment?.transactionRef || ''}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Custom Delete Confirmation Modal */}
      {deletingCoupon && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl w-full max-w-sm p-6 shadow-2xl border border-slate-200 space-y-4">
            <h3 className="text-base font-black text-[#0A192F]">Delete Coupon Code?</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Are you sure you want to delete{' '}
              <span className="font-mono font-bold text-slate-900">{deletingCoupon.code}</span>? Past payment receipts retain the historical coupon code text cleanly.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeletingCoupon(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmDelete}
                disabled={deletingBusy}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-xs font-extrabold cursor-pointer"
              >
                {deletingBusy ? 'Deleting...' : 'Delete Coupon'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
