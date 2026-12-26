import React, { useMemo, useState } from 'react';
import { Check, Library, Pause, Play, Search, X } from 'lucide-react';
import { toArabicDigits } from '@/lib/cairoSchedule';
import { formatArabicDurationLabel } from '@/lib/githubAudioUpload';
import { getArabicDayName } from '@/lib/weeklyScheduleSync';
import type { ReusableAudioOption } from '@/types/radio';

interface ReusableAudioPickerProps {
  idPrefix: string;
  options: ReusableAudioOption[];
  selectedAudioUrl: string | null;
  previewingUrl: string | null;
  onPreviewUrl: (url: string) => void;
  onSelect: (option: ReusableAudioOption) => void;
  onClose: () => void;
}

const formatDaysUsedSummary = (days: number[]): string => {
  if (days.length >= 7) {
    return 'مستخدم في جميع أيام الأسبوع';
  }
  if (days.length <= 3) {
    return `مستخدم في: ${days.map((d) => getArabicDayName(d as 0 | 1 | 2 | 3 | 4 | 5 | 6)).join('، ')}`;
  }
  return `مستخدم في ${toArabicDigits(days.length)} أيام`;
};

/**
 * Searchable inline picker showing unique previously-uploaded audio files
 * across all 7 days of `weekly_schedule` so the admin can reuse MP3s
 * across multiple days with zero re-uploads.
 */
export const ReusableAudioPicker: React.FC<ReusableAudioPickerProps> =
  React.memo(
    ({
      idPrefix,
      options,
      selectedAudioUrl,
      previewingUrl,
      onPreviewUrl,
      onSelect,
      onClose,
    }) => {
      const [query, setQuery] = useState('');

      const filtered = useMemo(() => {
        const q = query.trim().toLowerCase();
        if (!q) return options;
        return options.filter(
          (opt) =>
            opt.title.toLowerCase().includes(q) ||
            opt.audio_url.toLowerCase().includes(q)
        );
      }, [options, query]);

      return (
        <div className="rounded-xl border border-brass-500/75 bg-mahogany-950/95 p-3 shadow-inner">
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 font-kufi text-xs font-bold text-dial-glow">
              <Library aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
              <span>
                اختر من الملفات المرفوعة سابقاً ({toArabicDigits(options.length)})
              </span>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="إغلاق قائمة الملفات المرفوعة سابقاً"
              className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border border-brass-700/80 bg-mahogany-900 text-brass-300 hover:bg-mahogany-800"
            >
              <X aria-hidden="true" className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="relative mb-2.5">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-brass-300/65"
            />
            <input
              id={`${idPrefix}-reusable-search`}
              name={`${idPrefix}ReusableSearch`}
              type="text"
              autoComplete="off"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="ابحث باسم الصلاة أو الترنيمة أو العظة…"
              className="min-h-[40px] w-full rounded-xl border border-brass-700/80 bg-mahogany-900 py-1.5 pl-3 pr-9 font-body text-sm text-dial-cream placeholder:text-brass-300/40 focus:border-dial-glow focus:outline-none"
            />
          </div>

          {filtered.length === 0 ? (
            <p className="rounded-lg border border-brass-800/60 bg-mahogany-900/60 px-3 py-4 text-center font-kufi text-xs text-brass-300/80">
              {options.length === 0
                ? 'لا توجد ملفات مرفوعة سابقاً في الجدول الأسبوعي بعد.'
                : 'لا توجد نتائج مطابقة لبحثك.'}
            </p>
          ) : (
            <ul className="max-h-56 space-y-1.5 overflow-y-auto pl-1">
              {filtered.map((opt) => {
                const isSelected = selectedAudioUrl === opt.audio_url;
                const isPreviewing = previewingUrl === opt.audio_url;

                return (
                  <li
                    key={opt.audio_url}
                    className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 transition-colors ${
                      isSelected
                        ? 'border-dial-glow bg-dial-glow/15'
                        : 'border-brass-800/75 bg-mahogany-900/85 hover:border-brass-600'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelect(opt)}
                      className="min-w-0 flex-1 cursor-pointer text-right"
                    >
                      <p className="truncate font-body text-sm font-bold text-dial-cream">
                        {opt.title}
                      </p>
                      <p className="mt-0.5 truncate font-kufi text-[10px] text-brass-300/85">
                        {formatArabicDurationLabel(opt.duration_seconds)} •{' '}
                        {formatDaysUsedSummary(opt.daysUsed)}
                      </p>
                    </button>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onPreviewUrl(opt.audio_url)}
                        aria-label={
                          isPreviewing
                            ? `إيقاف معاينة ${opt.title}`
                            : `معاينة ${opt.title}`
                        }
                        className={`inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border transition-colors ${
                          isPreviewing
                            ? 'border-dial-glow bg-dial-glow/20 text-dial-glow'
                            : 'border-brass-700 bg-mahogany-950 text-brass-300 hover:bg-mahogany-800'
                        }`}
                      >
                        {isPreviewing ? (
                          <Pause aria-hidden="true" className="h-3.5 w-3.5" />
                        ) : (
                          <Play aria-hidden="true" className="h-3.5 w-3.5" />
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => onSelect(opt)}
                        className={`inline-flex min-h-[32px] cursor-pointer items-center gap-1 rounded-lg border px-2.5 font-kufi text-[11px] font-bold transition-colors ${
                          isSelected
                            ? 'border-dial-glow bg-dial-glow text-mahogany-950'
                            : 'border-brass-600 bg-mahogany-800 text-dial-cream hover:border-dial-glow hover:bg-mahogany-700'
                        }`}
                      >
                        <Check aria-hidden="true" className="h-3 w-3" />
                        <span>{isSelected ? 'مختار' : 'اختيار'}</span>
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      );
    }
  );

ReusableAudioPicker.displayName = 'ReusableAudioPicker';
