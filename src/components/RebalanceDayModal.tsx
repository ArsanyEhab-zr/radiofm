import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Loader2,
  Lock,
  Radio,
  Sparkles,
  X,
} from 'lucide-react';
import {
  formatEndTimeArabic,
  type RebalanceDayResult,
} from '@/lib/autoScheduleDistributor';
import { formatStartTimeArabic, toArabicDigits } from '@/lib/cairoSchedule';
import { getArabicDayName } from '@/lib/weeklyScheduleSync';
import type { DayOfWeek } from '@/types/radio';

interface RebalanceDayModalProps {
  isOpen: boolean;
  selectedDow: DayOfWeek;
  isSelectedToday: boolean;
  preview: RebalanceDayResult;
  onCancel: () => void;
  onConfirm: () => Promise<void>;
}

/**
 * Compact Arabic confirmation preview modal for one-click Day Auto-Distribution.
 * Shows locked pinned items count, Before -> After times for unpinned items,
 * and any overflow warnings before applying atomic Supabase updates.
 */
export const RebalanceDayModal: React.FC<RebalanceDayModalProps> = ({
  isOpen,
  selectedDow,
  isSelectedToday,
  preview,
  onCancel,
  onConfirm,
}) => {
  const [isApplying, setIsApplying] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const onCancelRef = useRef(onCancel);
  const isApplyingRef = useRef(isApplying);
  onCancelRef.current = onCancel;
  isApplyingRef.current = isApplying;

  useEffect(() => {
    if (!isOpen) {
      setIsApplying(false);
      setErrorMsg(null);
      return;
    }

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isApplyingRef.current) {
        event.preventDefault();
        onCancelRef.current();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [isOpen]);

  if (!isOpen || typeof document === 'undefined') {
    return null;
  }

  const dayName = getArabicDayName(selectedDow);
  const changedUpdates = preview.updates.filter((u) => u.changed);

  const handleBackdropClick = (event: React.MouseEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget && !isApplying) {
      onCancel();
    }
  };

  const handleApply = async () => {
    if (isApplying || changedUpdates.length === 0) return;
    setErrorMsg(null);
    setIsApplying(true);
    try {
      await onConfirm();
      onCancel();
    } catch (err) {
      setErrorMsg(`تعذر تطبيق التوزيع التلقائي: ${(err as Error).message}`);
    } finally {
      setIsApplying(false);
    }
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="rebalance-day-modal-title"
      dir="rtl"
      onClick={handleBackdropClick}
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm sm:p-4"
    >
      <div className="relative z-[10000] flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border-2 border-brass-500 bg-mahogany-950 mahogany-cabinet text-right shadow-[0_24px_60px_rgba(0,0,0,0.95),inset_0_1px_0_rgba(245,224,155,0.2)]">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-brass-700/50 px-4 py-4 sm:px-6">
          <div className="flex items-start gap-3">
            <span
              aria-hidden="true"
              className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-brass-500/80 bg-mahogany-900 text-dial-glow shadow-inner"
            >
              <Sparkles className="h-5 w-5" />
            </span>

            <div className="min-w-0">
              <h3
                id="rebalance-day-modal-title"
                className="font-calligraphy text-2xl font-bold leading-snug text-dial-cream calligraphy-engraved"
              >
                توزيع تلقائي للفراغات — يوم {dayName}
              </h3>
              <p className="mt-0.5 font-body text-xs leading-relaxed text-brass-200/90 sm:text-sm">
                ترتيب جميع الفقرات غير المثبّتة تلقائياً في الأماكن الفارغة بدون أي تداخل مع الفقرات المثبّتة.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={isApplying}
            onClick={onCancel}
            aria-label="إغلاق"
            className="inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-brass-700/80 bg-mahogany-900 text-brass-300 hover:bg-mahogany-800 disabled:opacity-50"
          >
            <X aria-hidden="true" className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-3.5 overflow-y-auto px-4 py-4 sm:px-6">
          {/* Pinned & Unpinned Summary */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="rounded-xl border border-amber-500/45 bg-amber-950/30 px-3.5 py-2.5">
              <p className="inline-flex items-center gap-1.5 font-kufi text-xs font-bold text-amber-200">
                <Lock aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                <span>
                  {toArabicDigits(preview.pinnedCount)} فقرة مثبّتة
                </span>
              </p>
              <p className="mt-0.5 font-kufi text-[11px] text-amber-100/85">
                لن تتغير مواعيدها نهائياً
              </p>
            </div>

            <div className="rounded-xl border border-brass-600/65 bg-mahogany-900/90 px-3.5 py-2.5">
              <p className="font-kufi text-xs font-bold text-dial-glow">
                {toArabicDigits(changedUpdates.length)} فقرة سيتغير موعدها
              </p>
              <p className="mt-0.5 font-kufi text-[11px] text-brass-300/85">
                من إجمالي {toArabicDigits(preview.updates.length)} فقرة غير مثبّتة مفعّلة
              </p>
            </div>
          </div>

          {/* Overflow Warning */}
          {preview.unplaced.length > 0 && (
            <div className="rounded-xl border border-red-500/60 bg-red-950/45 px-3.5 py-3">
              <p className="inline-flex items-center gap-1.5 font-kufi text-xs font-bold text-red-200">
                <AlertTriangle aria-hidden="true" className="h-4 w-4 shrink-0" />
                <span>
                  تنبيه: {toArabicDigits(preview.unplaced.length)} فقرة لا تتسع في الفراغات بين الفقرات المثبّتة وستبقى كما هي:
                </span>
              </p>
              <ul className="mt-1.5 space-y-1 pr-5 font-kufi text-[11px] text-red-100/90">
                {preview.unplaced.map((item) => (
                  <li key={item.id}>
                    • {item.title} (حالياً {formatStartTimeArabic(item.oldStartTime)})
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Before -> After Preview List */}
          {preview.updates.length === 0 ? (
            <p className="rounded-xl border border-brass-700/50 bg-mahogany-900/60 px-4 py-6 text-center font-body text-sm text-brass-200/85">
              لا توجد فقرات غير مثبّتة مفعّلة لإعادة توزيعها في يوم {dayName}.
            </p>
          ) : changedUpdates.length === 0 ? (
            <p className="rounded-xl border border-emerald-500/45 bg-emerald-950/30 px-4 py-5 text-center font-kufi text-xs font-bold text-emerald-200">
              جميع الفقرات غير المثبّتة مرتّبة بالفعل في الأماكن الفارغة بدون أي تغيير مطلوب.
            </p>
          ) : (
            <div className="space-y-2">
              <p className="font-kufi text-xs font-bold text-brass-200">
                معاينة المواعيد قبل وبعد التوزيع:
              </p>
              <ul className="space-y-2">
                {preview.updates.map((upd) => (
                  <li
                    key={upd.id}
                    className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2.5 ${
                      upd.changed
                        ? 'border-brass-600/75 bg-mahogany-900/90'
                        : 'border-brass-800/60 bg-mahogany-950/60 opacity-75'
                    }`}
                  >
                    <span className="min-w-0 flex-1 break-words font-body text-sm font-bold text-dial-cream">
                      {upd.title}
                    </span>

                    <div className="flex shrink-0 items-center gap-1.5 font-kufi text-xs tabular-nums">
                      <span className="rounded-md border border-brass-700/70 bg-mahogany-950 px-2 py-0.5 text-brass-300">
                        {formatStartTimeArabic(upd.oldStartTime)}
                      </span>
                      <ArrowLeft
                        aria-hidden="true"
                        className="h-3.5 w-3.5 text-brass-400"
                      />
                      <span
                        className={`rounded-md border px-2 py-0.5 font-bold ${
                          upd.changed
                            ? 'border-emerald-500/60 bg-emerald-950/65 text-emerald-200'
                            : 'border-brass-700/60 bg-mahogany-900 text-brass-200'
                        }`}
                      >
                        {formatStartTimeArabic(upd.newStartTime)}
                      </span>
                      <span className="hidden text-[10px] text-brass-300/75 sm:inline">
                        (حتى {formatEndTimeArabic(upd.endTime)})
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {isSelectedToday && changedUpdates.length > 0 && (
            <p className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/45 bg-emerald-950/35 px-3 py-2 font-kufi text-[11px] font-bold text-emerald-200">
              <Radio aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
              <span>
                يوم {dayName} هو جدول اليوم — سيتم تحديث البث المباشر تلقائياً فور التأكيد.
              </span>
            </p>
          )}

          {errorMsg && (
            <p
              role="alert"
              className="rounded-xl border border-red-500/60 bg-red-950/50 px-3.5 py-2.5 font-kufi text-xs font-semibold text-red-200"
            >
              {errorMsg}
            </p>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-brass-700/50 bg-mahogany-950/90 px-4 py-3.5 sm:px-6">
          <button
            type="button"
            disabled={isApplying}
            onClick={onCancel}
            className="inline-flex min-h-[44px] min-w-[90px] cursor-pointer items-center justify-center rounded-xl border border-brass-600 bg-mahogany-800 px-4 py-2 font-kufi text-xs font-bold text-dial-cream transition-colors hover:bg-mahogany-700 disabled:opacity-50 sm:text-sm"
          >
            إلغاء
          </button>

          <button
            type="button"
            disabled={isApplying || changedUpdates.length === 0}
            onClick={() => void handleApply()}
            className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-brass-200 brass-plate px-5 py-2 font-kufi text-xs font-bold text-mahogany-950 shadow-md transition-transform hover:scale-[1.01] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-55 sm:text-sm"
          >
            {isApplying ? (
              <Loader2
                aria-hidden="true"
                className="h-4 w-4 animate-spin shrink-0"
              />
            ) : (
              <Check aria-hidden="true" className="h-4 w-4 shrink-0" />
            )}
            <span>
              {isApplying
                ? 'جارٍ تطبيق التوزيع…'
                : `تأكيد التوزيع (${toArabicDigits(changedUpdates.length)})`}
            </span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
