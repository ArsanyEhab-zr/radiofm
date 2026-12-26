import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, CheckSquare, Copy, Radio, Square, X } from 'lucide-react';
import { toArabicDigits } from '@/lib/cairoSchedule';
import {
  EGYPTIAN_WEEK_DAYS,
  getArabicDayName,
} from '@/lib/weeklyScheduleSync';
import type { DayOfWeek } from '@/types/radio';

interface CopyDayScheduleModalProps {
  isOpen: boolean;
  sourceDow: DayOfWeek;
  todayCairoDow: DayOfWeek;
  dayCounts: Record<DayOfWeek, number>;
  onCancel: () => void;
  onConfirmCopy: (targetDows: DayOfWeek[]) => Promise<void>;
}

/**
 * Vintage mahogany/brass modal allowing the admin to copy all schedule items
 * from the currently selected day into one or more target days of the week.
 * Rendered in a Portal directly into document.body to avoid card clipping.
 */
export const CopyDayScheduleModal: React.FC<CopyDayScheduleModalProps> = ({
  isOpen,
  sourceDow,
  todayCairoDow,
  dayCounts,
  onCancel,
  onConfirmCopy,
}) => {
  const [selectedTargets, setSelectedTargets] = useState<DayOfWeek[]>([]);
  const [isCopying, setIsCopying] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const onCancelRef = useRef(onCancel);
  const isCopyingRef = useRef(isCopying);
  onCancelRef.current = onCancel;
  isCopyingRef.current = isCopying;

  const candidateDays = useMemo(
    () => EGYPTIAN_WEEK_DAYS.filter((day) => day.dow !== sourceDow),
    [sourceDow]
  );

  useEffect(() => {
    if (!isOpen) {
      setSelectedTargets([]);
      setIsCopying(false);
      setErrorMsg(null);
      return;
    }

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isCopyingRef.current) {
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

  const sourceName = getArabicDayName(sourceDow);
  const sourceCount = dayCounts[sourceDow] ?? 0;
  const allSelected = selectedTargets.length === candidateDays.length;
  const includesToday = selectedTargets.includes(todayCairoDow);

  const toggleDay = (dow: DayOfWeek) => {
    setErrorMsg(null);
    setSelectedTargets((prev) =>
      prev.includes(dow) ? prev.filter((d) => d !== dow) : [...prev, dow]
    );
  };

  const toggleSelectAll = () => {
    setErrorMsg(null);
    if (allSelected) {
      setSelectedTargets([]);
    } else {
      setSelectedTargets(candidateDays.map((d) => d.dow));
    }
  };

  const handleBackdropClick = (event: React.MouseEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget && !isCopying) {
      onCancel();
    }
  };

  const handleConfirm = async () => {
    if (selectedTargets.length === 0 || isCopying) return;
    setErrorMsg(null);
    setIsCopying(true);
    try {
      await onConfirmCopy(selectedTargets);
      onCancel();
    } catch (err) {
      setErrorMsg(`تعذر نسخ الجدول: ${(err as Error).message}`);
    } finally {
      setIsCopying(false);
    }
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="copy-day-schedule-title"
      dir="rtl"
      onClick={handleBackdropClick}
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
    >
      <div className="relative z-[10000] max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border-2 border-brass-500 bg-mahogany-950 mahogany-cabinet p-5 text-right shadow-[0_24px_60px_rgba(0,0,0,0.95),inset_0_1px_0_rgba(245,224,155,0.2)] sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <span
              aria-hidden="true"
              className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-brass-500/80 bg-mahogany-900 text-dial-glow shadow-inner"
            >
              <Copy className="h-5 w-5" />
            </span>

            <div className="min-w-0">
              <h3
                id="copy-day-schedule-title"
                className="font-calligraphy text-2xl font-bold leading-snug text-dial-cream calligraphy-engraved"
              >
                نسخ جدول يوم {sourceName}
              </h3>
              <p className="mt-1 font-body text-sm leading-relaxed text-brass-200/90">
                اختر يوماً أو أكثر لنسخ جميع مواعيد يوم {sourceName} ({toArabicDigits(sourceCount)} موعد) إليها.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={isCopying}
            onClick={onCancel}
            aria-label="إغلاق"
            className="inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-brass-700/80 bg-mahogany-900 text-brass-300 hover:bg-mahogany-800 disabled:opacity-50"
          >
            <X aria-hidden="true" className="h-4 w-4" />
          </button>
        </div>

        {/* Select All Quick Action */}
        <div className="mt-4 flex items-center justify-between gap-2">
          <span className="font-kufi text-xs font-bold text-brass-200">
            الأيام المستهدفة:
          </span>
          <button
            type="button"
            disabled={isCopying}
            onClick={toggleSelectAll}
            className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-lg border border-brass-600/80 bg-mahogany-900 px-3 py-1.5 font-kufi text-xs font-bold text-dial-glow transition-colors hover:border-dial-glow hover:bg-mahogany-800 disabled:opacity-50"
          >
            {allSelected ? (
              <CheckSquare aria-hidden="true" className="h-3.5 w-3.5" />
            ) : (
              <Square aria-hidden="true" className="h-3.5 w-3.5" />
            )}
            <span>{allSelected ? 'إلغاء تحديد الكل' : 'تحديد كل الأيام'}</span>
          </button>
        </div>

        {/* 6 Candidate Day Toggle Cards */}
        <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          {candidateDays.map(({ dow, nameAr }) => {
            const isSelected = selectedTargets.includes(dow);
            const isToday = dow === todayCairoDow;
            const count = dayCounts[dow] ?? 0;

            return (
              <button
                key={dow}
                type="button"
                disabled={isCopying}
                onClick={() => toggleDay(dow)}
                aria-pressed={isSelected}
                className={`flex min-h-[58px] cursor-pointer flex-col items-start justify-between gap-1 rounded-xl border px-3 py-2.5 text-right transition-all disabled:opacity-50 ${
                  isSelected
                    ? 'border-dial-glow bg-dial-glow/15 text-dial-cream shadow-[0_0_12px_rgba(245,224,155,0.18)]'
                    : 'border-brass-700/75 bg-mahogany-900/90 text-brass-200 hover:border-brass-500 hover:bg-mahogany-800'
                }`}
              >
                <div className="flex w-full items-center justify-between gap-1.5">
                  <span className="font-kufi text-sm font-bold">{nameAr}</span>
                  <span
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${
                      isSelected
                        ? 'border-dial-glow bg-dial-glow text-mahogany-950'
                        : 'border-brass-600/80 bg-mahogany-950 text-transparent'
                    }`}
                  >
                    <Check aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={3} />
                  </span>
                </div>

                <div className="flex w-full flex-wrap items-center gap-1.5">
                  <span className="font-kufi text-[10px] text-brass-300/85">
                    {toArabicDigits(count)} موعد حالياً
                  </span>
                  {isToday && (
                    <span className="inline-flex items-center gap-0.5 rounded bg-emerald-950/80 px-1.5 py-0.5 font-kufi text-[9px] font-bold text-emerald-300 border border-emerald-500/50">
                      <Radio aria-hidden="true" className="h-2.5 w-2.5" />
                      <span>اليوم</span>
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>

        {/* Clear Arabic Confirmation Notice */}
        <div className="mt-4 space-y-1.5 rounded-xl border border-amber-500/45 bg-amber-950/35 px-3.5 py-3 font-body text-xs leading-relaxed text-amber-100/95 sm:text-sm">
          <p>
            تنبيه: سيتم استبدال مواعيد الأيام المختارة بنسخة مطابقة من جدول يوم{' '}
            <strong className="text-dial-glow">{sourceName}</strong>. الملفات الصوتية تُشارك تلقائياً بدون إعادة رفع.
          </p>
          {includesToday && (
            <p className="font-kufi text-xs font-bold text-emerald-300">
              • يشمل الاختيار جدول اليوم ({getArabicDayName(todayCairoDow)}) — سيتم تحديث البث المباشر فوراً بعد النسخ.
            </p>
          )}
        </div>

        {errorMsg && (
          <p
            role="alert"
            className="mt-3 rounded-xl border border-red-500/60 bg-red-950/50 px-3.5 py-2.5 font-kufi text-xs font-semibold text-red-200"
          >
            {errorMsg}
          </p>
        )}

        <div className="mt-5 flex flex-wrap items-center justify-end gap-2.5 border-t border-brass-700/45 pt-4">
          <button
            type="button"
            disabled={isCopying}
            onClick={onCancel}
            className="inline-flex min-h-[44px] min-w-[92px] cursor-pointer items-center justify-center rounded-xl border border-brass-600 bg-mahogany-800 px-4 py-2 font-kufi text-xs font-bold text-dial-cream transition-colors hover:bg-mahogany-700 disabled:opacity-60 sm:text-sm"
          >
            إلغاء
          </button>

          <button
            type="button"
            disabled={selectedTargets.length === 0 || isCopying}
            onClick={() => void handleConfirm()}
            className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-brass-200 brass-plate px-5 py-2 font-kufi text-xs font-bold text-mahogany-950 shadow-md transition-transform hover:scale-[1.01] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-55 sm:text-sm"
          >
            <Copy aria-hidden="true" className="h-4 w-4 shrink-0" />
            <span>
              {isCopying
                ? 'جارٍ نسخ الجدول…'
                : selectedTargets.length === 0
                  ? 'اختر يوماً للنسخ'
                  : `نسخ إلى ${toArabicDigits(selectedTargets.length)} ${
                      selectedTargets.length === 1
                        ? 'يوم'
                        : selectedTargets.length === 2
                          ? 'يومين'
                          : 'أيام'
                    }`}
            </span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
