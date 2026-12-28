import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Clock,
  Copy,
  Edit3,
  FileAudio,
  FolderUp,
  Library,
  Link2,
  Pause,
  Pin,
  Play,
  Plus,
  Power,
  Radio,
  RefreshCw,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  BatchAudioUploadModal,
  type BatchUploadCompleteSummary,
} from '@/components/BatchAudioUploadModal';
import { ConfirmDialogModal } from '@/components/ConfirmDialogModal';
import { CopyDayScheduleModal } from '@/components/CopyDayScheduleModal';
import { RebalanceDayModal } from '@/components/RebalanceDayModal';
import { ReusableAudioPicker } from '@/components/ReusableAudioPicker';
import { detectAudioDurationSeconds } from '@/lib/audioDuration';
import { validateAndNormalizeTrackUrl } from '@/lib/audioUrlHelper';
import {
  findAutoSlotsForNewTracks,
  formatEndTimeArabic,
  rebalanceUnpinnedItemsInDay,
  type RebalanceDayResult,
} from '@/lib/autoScheduleDistributor';
import {
  formatStartTimeArabic,
  isValidStartTime,
  toArabicDigits,
} from '@/lib/cairoSchedule';
import {
  detectLocalAudioDuration,
  formatArabicDurationLabel,
  formatFileSizeArabicMb,
  formatUploadStageArabicLabel,
  uploadAudioToGithub,
  type UploadProgressStage,
} from '@/lib/githubAudioUpload';
import {
  EGYPTIAN_WEEK_DAYS,
  getArabicDayName,
  sortWeeklyScheduleItems,
} from '@/lib/weeklyScheduleSync';
import type {
  DayOfWeek,
  ReusableAudioOption,
  WeeklyScheduleItem,
} from '@/types/radio';

const ACCEPTED_AUDIO_TYPES =
  'audio/mpeg,audio/mp3,audio/mp4,audio/m4a,audio/aac,audio/ogg,audio/wav,.mp3,.m4a,.ogg,.wav,.aac';

const parseSequenceOrder = (raw: string): number => {
  const normalized = raw
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[^\d]/g, '');
  const parsed = Number.parseInt(normalized, 10);
  if (!Number.isFinite(parsed) || parsed < 1) return 1;
  return Math.min(20, parsed);
};

interface AddScheduleItemFormProps {
  selectedDow: DayOfWeek;
  existingDayItems: WeeklyScheduleItem[];
  reusableAudioOptions: ReusableAudioOption[];
  previewingUrl: string | null;
  onPreviewUrl: (url: string) => void;
  onCreateItem: (
    input: Omit<WeeklyScheduleItem, 'id' | 'created_at'>
  ) => Promise<void>;
}

/**
 * Isolated top-level form for adding a new scheduled prayer slot to the selected weekday.
 * Memoized at module scope so list re-renders, audio previews, or delete
 * confirmations never disturb active typing, IME composition, or clipboard paste.
 */
const AddScheduleItemForm: React.FC<AddScheduleItemFormProps> = React.memo(
  ({
    selectedDow,
    existingDayItems,
    reusableAudioOptions,
    previewingUrl,
    onPreviewUrl,
    onCreateItem,
  }) => {
    const [title, setTitle] = useState('');
    const [timeMode, setTimeMode] = useState<'manual' | 'auto'>('manual');
    const [startTime, setStartTime] = useState('06:00');
    const [sequenceOrderInput, setSequenceOrderInput] = useState('1');
    const [pinNewItem, setPinNewItem] = useState(false);
    const [selectedFile, setSelectedFile] = useState<File | null>(null);
    const [detectedFileDuration, setDetectedFileDuration] = useState<
      number | null
    >(null);
    const [selectedReusable, setSelectedReusable] =
      useState<ReusableAudioOption | null>(null);
    const [showReusablePicker, setShowReusablePicker] = useState(false);
    const [showManualUrl, setShowManualUrl] = useState(false);
    const [manualAudioUrl, setManualAudioUrl] = useState('');
    const [uploadProgress, setUploadProgress] = useState<number | null>(null);
    const [uploadStage, setUploadStage] =
      useState<UploadProgressStage>('compressing');
    const [formError, setFormError] = useState<string | null>(null);
    const [isSavingNew, setIsSavingNew] = useState(false);

    const newFileInputRef = useRef<HTMLInputElement | null>(null);
    const isTitleDirtyRef = useRef(false);
    const fileRequestIdRef = useRef(0);

    const selectedDayName = getArabicDayName(selectedDow);

    const liveAddUrlCheck = useMemo(() => {
      if (!showManualUrl || !manualAudioUrl.trim()) return null;
      return validateAndNormalizeTrackUrl(manualAudioUrl);
    }, [showManualUrl, manualAudioUrl]);

    const candidateDurationForPreview = useMemo<number | null>(() => {
      if (selectedFile) return detectedFileDuration;
      if (selectedReusable) return selectedReusable.duration_seconds;
      return null;
    }, [selectedFile, detectedFileDuration, selectedReusable]);

    const liveAutoSlotPreview = useMemo(() => {
      if (timeMode !== 'auto' || candidateDurationForPreview === null) {
        return null;
      }
      return findAutoSlotsForNewTracks(existingDayItems, [
        {
          id: 'single-draft',
          title: title.trim() || 'فقرة جديدة',
          durationSeconds: candidateDurationForPreview,
        },
      ]);
    }, [timeMode, candidateDurationForPreview, existingDayItems, title]);

    const autoPreviewPlaced = liveAutoSlotPreview?.placed[0] ?? null;
    const autoPreviewUnplaced = liveAutoSlotPreview?.unplaced[0] ?? null;

    const handleSelectNewFile = async (
      e: React.ChangeEvent<HTMLInputElement>
    ) => {
      const file = e.target.files?.[0] ?? null;
      const reqId = ++fileRequestIdRef.current;
      setFormError(null);
      setSelectedFile(file);
      setDetectedFileDuration(null);
      if (file) {
        setSelectedReusable(null);
        setShowReusablePicker(false);
      }

      if (!file) return;
      if (!isTitleDirtyRef.current && !title.trim()) {
        const cleanedName = file.name
          .replace(/\.[^.]+$/, '')
          .replace(/[-_]+/g, ' ')
          .trim();
        if (cleanedName) setTitle(cleanedName);
      }

      const seconds = await detectLocalAudioDuration(file, 1800);
      if (fileRequestIdRef.current === reqId) {
        setDetectedFileDuration(seconds);
      }
    };

    const clearNewFile = () => {
      fileRequestIdRef.current += 1;
      setSelectedFile(null);
      setDetectedFileDuration(null);
      if (newFileInputRef.current) {
        newFileInputRef.current.value = '';
      }
    };

    const handleChooseReusable = useCallback(
      (option: ReusableAudioOption) => {
        setFormError(null);
        fileRequestIdRef.current += 1;
        setSelectedFile(null);
        setDetectedFileDuration(null);
        if (newFileInputRef.current) {
          newFileInputRef.current.value = '';
        }
        setManualAudioUrl('');
        setShowManualUrl(false);
        setSelectedReusable(option);
        setShowReusablePicker(false);

        if (!isTitleDirtyRef.current && !title.trim()) {
          setTitle(option.title);
        }
      },
      [title]
    );

    const handleAddSubmit = async (e: React.FormEvent) => {
      e.preventDefault();
      setFormError(null);

      if (!title.trim()) {
        setFormError('من فضلك اكتب اسم الصلاة أو الخدمة الأول.');
        return;
      }

      if (timeMode === 'manual' && !isValidStartTime(startTime)) {
        setFormError('من فضلك اختار وقت صحيح بتوقيت مصر.');
        return;
      }

      if (
        !selectedFile &&
        !selectedReusable &&
        (!showManualUrl || !manualAudioUrl.trim())
      ) {
        setFormError(
          'من فضلك ارفع ملفاً صوتياً من جهازك أو اختر من الملفات المرفوعة سابقاً.'
        );
        return;
      }

      setIsSavingNew(true);
      setUploadProgress(null);

      try {
        let finalAudioUrl = '';
        let finalAssetId: number | null = null;
        let finalDuration = detectedFileDuration ?? 1800;
        let assignedStartTime = startTime.trim();
        let assignedSequenceOrder = parseSequenceOrder(sequenceOrderInput);

        if (selectedFile) {
          if (!detectedFileDuration) {
            finalDuration = await detectLocalAudioDuration(selectedFile, 1800);
          }

          if (timeMode === 'auto') {
            const slotCheck = findAutoSlotsForNewTracks(existingDayItems, [
              {
                id: 'single-submit',
                title: title.trim(),
                durationSeconds: finalDuration,
              },
            ]);
            if (slotCheck.placed.length === 0) {
              setFormError(
                slotCheck.unplaced[0]?.reason ??
                  `لا توجد فترة فارغة متصلة في يوم ${selectedDayName} تتسع لمدة هذا الملف.`
              );
              return;
            }
            assignedStartTime = slotCheck.placed[0].startTime;
            assignedSequenceOrder = slotCheck.placed[0].sequenceOrder;
          }

          setUploadStage('compressing');
          setUploadProgress(0);
          const uploaded = await uploadAudioToGithub({
            file: selectedFile,
            durationSeconds: finalDuration,
            onProgress: (pct, stage) => {
              setUploadStage(stage);
              setUploadProgress(pct);
            },
          });
          finalAudioUrl = uploaded.audio_url;
          finalAssetId = uploaded.github_asset_id;
          setUploadStage('saving');
          setUploadProgress(100);
        } else if (selectedReusable) {
          finalAudioUrl = selectedReusable.audio_url;
          finalAssetId = selectedReusable.github_asset_id ?? null;
          finalDuration = selectedReusable.duration_seconds;

          if (timeMode === 'auto') {
            const slotCheck = findAutoSlotsForNewTracks(existingDayItems, [
              {
                id: 'single-submit',
                title: title.trim(),
                durationSeconds: finalDuration,
              },
            ]);
            if (slotCheck.placed.length === 0) {
              setFormError(
                slotCheck.unplaced[0]?.reason ??
                  `لا توجد فترة فارغة متصلة في يوم ${selectedDayName} تتسع لمدة هذا الملف.`
              );
              return;
            }
            assignedStartTime = slotCheck.placed[0].startTime;
            assignedSequenceOrder = slotCheck.placed[0].sequenceOrder;
          }
        } else {
          const urlValidation = validateAndNormalizeTrackUrl(manualAudioUrl);
          if (!urlValidation.valid) {
            setFormError(
              urlValidation.error ||
                'من فضلك أدخل رابطاً صوتياً مباشراً ومؤمّناً.'
            );
            return;
          }
          finalAudioUrl = urlValidation.normalizedUrl;
          finalDuration = await detectAudioDurationSeconds(finalAudioUrl, 1800);

          if (timeMode === 'auto') {
            const slotCheck = findAutoSlotsForNewTracks(existingDayItems, [
              {
                id: 'single-submit',
                title: title.trim(),
                durationSeconds: finalDuration,
              },
            ]);
            if (slotCheck.placed.length === 0) {
              setFormError(
                slotCheck.unplaced[0]?.reason ??
                  `لا توجد فترة فارغة متصلة في يوم ${selectedDayName} تتسع لمدة هذا الملف.`
              );
              return;
            }
            assignedStartTime = slotCheck.placed[0].startTime;
            assignedSequenceOrder = slotCheck.placed[0].sequenceOrder;
          }
        }

        await onCreateItem({
          day_of_week: selectedDow,
          title: title.trim(),
          start_time: assignedStartTime,
          sequence_order: assignedSequenceOrder,
          audio_url: finalAudioUrl,
          github_asset_id: finalAssetId,
          duration_seconds: finalDuration,
          is_active: true,
          is_pinned: pinNewItem,
        });

        isTitleDirtyRef.current = false;
        setTitle('');
        setSequenceOrderInput('1');
        setPinNewItem(false);
        clearNewFile();
        setSelectedReusable(null);
        setShowReusablePicker(false);
        setManualAudioUrl('');
        setShowManualUrl(false);
      } catch (err) {
        setFormError(`تعذر حفظ الموعد: ${(err as Error).message}`);
      } finally {
        setIsSavingNew(false);
        setUploadProgress(null);
      }
    };

    return (
      <form
        onSubmit={handleAddSubmit}
        className="mb-5 grid grid-cols-1 gap-3.5 rounded-xl border border-brass-700/65 bg-mahogany-950/80 p-4 sm:grid-cols-12 sm:items-end"
        noValidate
      >
        {/* Timing Mode Segmented Toggle: Manual Time vs. Auto-Distribute */}
        <div className="sm:col-span-12">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              role="radiogroup"
              aria-label="طريقة تحديد الميعاد"
              className="inline-flex w-full flex-wrap gap-1.5 rounded-xl border border-brass-700/75 bg-mahogany-900/90 p-1 sm:w-auto"
            >
              <button
                type="button"
                role="radio"
                aria-checked={timeMode === 'manual'}
                disabled={isSavingNew}
                onClick={() => {
                  setFormError(null);
                  setTimeMode('manual');
                }}
                className={`inline-flex min-h-[38px] flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 font-kufi text-xs font-bold transition-all sm:flex-initial ${
                  timeMode === 'manual'
                    ? 'border border-brass-300/80 brass-plate text-mahogany-950 shadow-sm'
                    : 'text-brass-200 hover:bg-mahogany-800 hover:text-dial-cream'
                }`}
              >
                <Clock aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                <span>توقيت محدد</span>
              </button>

              <button
                type="button"
                role="radio"
                aria-checked={timeMode === 'auto'}
                disabled={isSavingNew}
                onClick={() => {
                  setFormError(null);
                  setTimeMode('auto');
                }}
                className={`inline-flex min-h-[38px] flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 font-kufi text-xs font-bold transition-all sm:flex-initial ${
                  timeMode === 'auto'
                    ? 'border border-brass-300/80 brass-plate text-mahogany-950 shadow-sm'
                    : 'text-brass-200 hover:bg-mahogany-800 hover:text-dial-cream'
                }`}
              >
                <Sparkles aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                <span>توزيع أوتوماتيك في الأماكن الفارغة</span>
              </button>
            </div>

            <label className="inline-flex min-h-[38px] cursor-pointer select-none items-center gap-2 rounded-xl border border-brass-700/70 bg-mahogany-900/80 px-3 py-1.5 font-kufi text-xs font-bold text-brass-200 hover:border-amber-400/60">
              <input
                type="checkbox"
                checked={pinNewItem}
                disabled={isSavingNew}
                onChange={(e) => setPinNewItem(e.target.checked)}
                className="h-4 w-4 accent-amber-500"
              />
              <Pin aria-hidden="true" className="h-3.5 w-3.5 text-amber-300" />
              <span>تثبيت هذا الموعد</span>
            </label>
          </div>
        </div>

        <div
          className={
            timeMode === 'auto'
              ? 'sm:col-span-12 md:col-span-5'
              : 'sm:col-span-12 md:col-span-5'
          }
        >
          <label
            htmlFor="schedule-new-title"
            className="mb-1.5 block font-kufi text-xs font-bold text-brass-200 sm:text-sm"
          >
            اسم الصلاة أو الخدمة (يوم {selectedDayName})
          </label>
          <input
            id="schedule-new-title"
            name="scheduleTitle"
            type="text"
            autoComplete="off"
            value={title}
            onChange={(e) => {
              isTitleDirtyRef.current = e.target.value.length > 0;
              setTitle(e.target.value);
            }}
            placeholder="مثال: صلاة باكر / القداس الإلهي"
            className="min-h-[46px] w-full rounded-xl border border-brass-700/80 bg-mahogany-900 px-3.5 py-2 font-body text-base text-dial-cream placeholder:text-brass-300/35 focus:border-dial-glow focus:outline-none"
          />
        </div>

        {timeMode === 'manual' ? (
          <>
            <div className="sm:col-span-6 md:col-span-4">
              <label
                htmlFor="schedule-new-time"
                className="mb-1.5 block font-kufi text-xs font-bold text-brass-200 sm:text-sm"
              >
                الميعاد (توقيت مصر)
              </label>
              <input
                id="schedule-new-time"
                name="scheduleStartTime"
                type="time"
                dir="ltr"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="min-h-[46px] w-full rounded-xl border border-brass-700/80 bg-mahogany-900 px-3 py-2 text-left font-kufi text-sm font-bold text-dial-cream focus:border-dial-glow focus:outline-none"
              />
            </div>

            <div className="sm:col-span-6 md:col-span-3">
              <label
                htmlFor="schedule-new-seq"
                className="mb-1.5 block font-kufi text-xs font-bold text-brass-200 sm:text-sm"
              >
                الترتيب في نفس الساعة
              </label>
              <input
                id="schedule-new-seq"
                name="scheduleSequenceOrder"
                type="text"
                inputMode="numeric"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                dir="ltr"
                value={sequenceOrderInput}
                onChange={(e) => setSequenceOrderInput(e.target.value)}
                onBlur={() =>
                  setSequenceOrderInput(
                    String(parseSequenceOrder(sequenceOrderInput))
                  )
                }
                className="min-h-[46px] w-full rounded-xl border border-brass-700/80 bg-mahogany-900 px-3 py-2 text-center font-kufi text-sm font-bold text-dial-cream focus:border-dial-glow focus:outline-none"
              />
            </div>
          </>
        ) : (
          <div className="sm:col-span-12 md:col-span-7">
            <span className="mb-1.5 block font-kufi text-xs font-bold text-brass-200 sm:text-sm">
              الموعد التلقائي المقترح (توقيت مصر)
            </span>

            {selectedFile && detectedFileDuration === null ? (
              <div className="flex min-h-[46px] items-center gap-2 rounded-xl border border-brass-600/70 bg-mahogany-900/90 px-3.5 py-2 font-kufi text-xs font-semibold text-brass-200">
                <Clock aria-hidden="true" className="h-4 w-4 shrink-0 text-dial-glow" />
                <span>جارٍ قراءة مدة الملف لحساب أقرب مكان فارغ…</span>
              </div>
            ) : autoPreviewPlaced ? (
              <div className="flex min-h-[46px] flex-wrap items-center gap-2 rounded-xl border border-emerald-500/65 bg-emerald-950/45 px-3.5 py-2 font-kufi text-xs font-bold text-emerald-200">
                <Sparkles aria-hidden="true" className="h-4 w-4 shrink-0 text-emerald-300" />
                <span>
                  سيتم وضعها تلقائياً الساعة{' '}
                  <strong className="text-dial-glow">
                    {formatStartTimeArabic(autoPreviewPlaced.startTime)}
                  </strong>{' '}
                  (حتى {formatEndTimeArabic(autoPreviewPlaced.endTime)})
                </span>
              </div>
            ) : autoPreviewUnplaced ? (
              <div
                role="alert"
                className="flex min-h-[46px] items-center gap-2 rounded-xl border border-red-500/70 bg-red-950/55 px-3.5 py-2 font-kufi text-xs font-bold text-red-200"
              >
                <AlertTriangle aria-hidden="true" className="h-4 w-4 shrink-0 text-red-300" />
                <span>
                  {autoPreviewUnplaced.reason} جرّب ملفاً أقصر أو اختر «توقيت محدد».
                </span>
              </div>
            ) : (
              <div className="flex min-h-[46px] items-center gap-2 rounded-xl border border-brass-700/70 bg-mahogany-900/80 px-3.5 py-2 font-kufi text-xs text-brass-200/90">
                <Sparkles aria-hidden="true" className="h-4 w-4 shrink-0 text-dial-glow" />
                <span>
                  اختر ملفاً صوتياً من جهازك أو من الملفات المرفوعة سابقاً ليظهر الموعد التلقائي فوراً.
                </span>
              </div>
            )}
          </div>
        )}

        {/* Direct File Picker + Reuse Uploaded File + Submit */}
        <div className="space-y-2.5 sm:col-span-12">
          <input
            ref={newFileInputRef}
            id="schedule-new-file"
            name="scheduleFile"
            type="file"
            accept={ACCEPTED_AUDIO_TYPES}
            onChange={(e) => void handleSelectNewFile(e)}
            className="sr-only"
          />

          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
            <label
              htmlFor="schedule-new-file"
              className="inline-flex min-h-[48px] flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-dashed border-brass-500/85 bg-mahogany-900/90 px-4 py-2.5 font-kufi text-xs font-bold text-dial-cream transition-colors hover:border-dial-glow hover:bg-mahogany-800 sm:text-sm"
            >
              <Upload
                aria-hidden="true"
                className="h-4 w-4 shrink-0 text-brass-300"
              />
              <span>
                {selectedFile
                  ? 'تغيير الملف الصوتي المختار'
                  : 'رفع ملف صوتي من جهازك'}
              </span>
            </label>

            {reusableAudioOptions.length > 0 && (
              <button
                type="button"
                disabled={isSavingNew}
                onClick={() => setShowReusablePicker((prev) => !prev)}
                className={`inline-flex min-h-[48px] cursor-pointer items-center justify-center gap-2 rounded-xl border px-4 py-2.5 font-kufi text-xs font-bold transition-colors disabled:opacity-60 sm:text-sm ${
                  showReusablePicker || selectedReusable
                    ? 'border-dial-glow bg-dial-glow/15 text-dial-glow'
                    : 'border-brass-600/85 bg-mahogany-900 text-brass-200 hover:border-brass-400 hover:bg-mahogany-800'
                }`}
              >
                <Library aria-hidden="true" className="h-4 w-4 shrink-0" />
                <span>اختيار من ملفات مرفوعة سابقاً</span>
              </button>
            )}

            <button
              type="submit"
              disabled={
                isSavingNew ||
                (timeMode === 'auto' && Boolean(autoPreviewUnplaced))
              }
              className="inline-flex min-h-[48px] cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-brass-200 brass-plate px-5 py-2.5 font-kufi text-sm font-bold text-mahogany-950 shadow-md transition-transform hover:scale-[1.01] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60 sm:min-w-[165px]"
            >
              <Plus
                aria-hidden="true"
                className="h-4 w-4 shrink-0"
                strokeWidth={2.5}
              />
              <span>
                {isSavingNew
                  ? 'جارٍ الحفظ…'
                  : `إضافة ليوم ${selectedDayName}`}
              </span>
            </button>
          </div>

          {/* Searchable Reuse Audio Picker */}
          {showReusablePicker && (
            <ReusableAudioPicker
              idPrefix="add-schedule"
              options={reusableAudioOptions}
              selectedAudioUrl={selectedReusable?.audio_url ?? null}
              previewingUrl={previewingUrl}
              onPreviewUrl={onPreviewUrl}
              onSelect={handleChooseReusable}
              onClose={() => setShowReusablePicker(false)}
            />
          )}

          {/* Selected Local File Summary Badge */}
          {selectedFile && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-brass-600/70 bg-mahogany-900/95 px-3.5 py-2.5">
              <div className="flex min-w-0 items-center gap-2.5">
                <FileAudio
                  aria-hidden="true"
                  className="h-4 w-4 shrink-0 text-dial-glow"
                />
                <div className="min-w-0">
                  <p className="truncate font-kufi text-xs font-bold text-dial-cream sm:text-sm">
                    {selectedFile.name}
                  </p>
                  <p className="font-kufi text-[11px] text-brass-300">
                    {formatFileSizeArabicMb(selectedFile.size)}
                    {detectedFileDuration
                      ? ` — ${formatArabicDurationLabel(detectedFileDuration)}`
                      : ' — جارٍ قراءة المدة…'}
                  </p>
                </div>
              </div>

              <button
                type="button"
                disabled={isSavingNew}
                onClick={clearNewFile}
                className="inline-flex min-h-[36px] cursor-pointer items-center gap-1 rounded-lg border border-brass-700 bg-mahogany-950 px-2.5 font-kufi text-[11px] font-bold text-brass-200 hover:bg-mahogany-800 disabled:opacity-50"
              >
                <X aria-hidden="true" className="h-3.5 w-3.5" />
                <span>إلغاء الملف</span>
              </button>
            </div>
          )}

          {/* Selected Reusable Audio Summary Badge */}
          {selectedReusable && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/55 bg-emerald-950/35 px-3.5 py-2.5">
              <div className="flex min-w-0 items-center gap-2.5">
                <Library
                  aria-hidden="true"
                  className="h-4 w-4 shrink-0 text-emerald-300"
                />
                <div className="min-w-0">
                  <p className="truncate font-kufi text-xs font-bold text-dial-cream sm:text-sm">
                    {selectedReusable.title}
                  </p>
                  <p className="font-kufi text-[11px] text-emerald-200/90">
                    ملف محفوظ مسبقاً (بدون إعادة رفع) —{' '}
                    {formatArabicDurationLabel(selectedReusable.duration_seconds)}
                  </p>
                </div>
              </div>

              <button
                type="button"
                disabled={isSavingNew}
                onClick={() => setSelectedReusable(null)}
                className="inline-flex min-h-[36px] cursor-pointer items-center gap-1 rounded-lg border border-emerald-600/60 bg-mahogany-950 px-2.5 font-kufi text-[11px] font-bold text-emerald-200 hover:bg-mahogany-800 disabled:opacity-50"
              >
                <X aria-hidden="true" className="h-3.5 w-3.5" />
                <span>إلغاء الاختيار</span>
              </button>
            </div>
          )}

          {/* Vintage Antique-Brass Upload Progress Bar */}
          {uploadProgress !== null && (
            <div
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={uploadProgress}
              className="space-y-1.5 rounded-xl border border-brass-500/75 bg-mahogany-950/90 p-3 shadow-inner"
            >
              <div className="flex items-center justify-between font-kufi text-xs font-bold text-dial-glow">
                <span>
                  {formatUploadStageArabicLabel(uploadStage, uploadProgress)}
                </span>
                <span className="tabular-nums">
                  {toArabicDigits(uploadProgress)}٪
                </span>
              </div>
              <div className="h-3 w-full overflow-hidden rounded-full border border-brass-700/70 bg-mahogany-900">
                <div
                  className="h-full rounded-full brass-trim-horizontal transition-all duration-200"
                  style={{ width: `${uploadProgress}%` }}
                />
              </div>
            </div>
          )}

          {/* Subtle Collapsed Secondary Manual URL Toggle (Hidden by Default) */}
          <div className="pt-0.5">
            <button
              type="button"
              onClick={() => {
                setShowManualUrl((prev) => {
                  const next = !prev;
                  if (next) {
                    setSelectedReusable(null);
                    setShowReusablePicker(false);
                  }
                  return next;
                });
              }}
              className="inline-flex cursor-pointer items-center gap-1.5 font-kufi text-[11px] font-semibold text-brass-300/80 underline-offset-4 hover:text-dial-glow hover:underline"
            >
              <Link2 aria-hidden="true" className="h-3.5 w-3.5" />
              <span>أو إدخال رابط صوتي مباشر يدوياً</span>
            </button>

            {showManualUrl && (
              <div className="mt-2 space-y-1.5">
                <input
                  id="schedule-new-url"
                  name="scheduleManualAudioUrl"
                  type="url"
                  inputMode="url"
                  dir="ltr"
                  autoComplete="off"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  value={manualAudioUrl}
                  onChange={(e) => setManualAudioUrl(e.target.value)}
                  placeholder="الصق الرابط الصوتي المباشر هنا"
                  className="min-h-[44px] w-full rounded-xl border border-brass-700/80 bg-mahogany-900 px-3.5 py-2 text-left font-kufi text-xs text-dial-cream placeholder:text-right placeholder:text-brass-300/40 focus:border-dial-glow focus:outline-none"
                />
                {!formError && liveAddUrlCheck && (
                  <p
                    role={liveAddUrlCheck.valid ? 'status' : 'alert'}
                    className={`font-kufi text-xs leading-relaxed ${
                      liveAddUrlCheck.valid
                        ? 'font-medium text-emerald-300/95'
                        : 'font-semibold text-amber-300'
                    }`}
                  >
                    {liveAddUrlCheck.valid
                      ? liveAddUrlCheck.hint
                      : liveAddUrlCheck.error}
                  </p>
                )}
              </div>
            )}
          </div>
        </div>

        {formError && (
          <p
            role="alert"
            className="rounded-xl border border-red-500/60 bg-red-950/50 px-3.5 py-2.5 font-kufi text-xs font-semibold leading-relaxed text-red-200 sm:col-span-12"
          >
            {formError}
          </p>
        )}
      </form>
    );
  }
);

AddScheduleItemForm.displayName = 'AddScheduleItemForm';

interface EditScheduleItemRowProps {
  item: WeeklyScheduleItem;
  reusableAudioOptions: ReusableAudioOption[];
  previewingUrl: string | null;
  onPreviewUrl: (url: string) => void;
  onSave: (
    item: WeeklyScheduleItem,
    patch: Partial<Omit<WeeklyScheduleItem, 'id' | 'created_at'>>
  ) => Promise<void>;
  onCancel: () => void;
}

/**
 * Isolated top-level inline editor row for a single weekly prayer item.
 * Initializes local draft values once on mount so background refreshes or
 * preview toggles never overwrite active edits.
 *
 * SHARED-AUDIO SAFETY:
 * Never passes `oldAssetId` / `oldAudioUrl` to `uploadAudioToGithub` directly;
 * parent `AdminStudioPage` deletes the replaced GitHub Release asset ONLY after
 * confirming 0 remaining references across `weekly_schedule`, `daily_schedule`,
 * and `filler_tracks`.
 */
const EditScheduleItemRow: React.FC<EditScheduleItemRowProps> = React.memo(
  ({
    item,
    reusableAudioOptions,
    previewingUrl,
    onPreviewUrl,
    onSave,
    onCancel,
  }) => {
    const [editTitle, setEditTitle] = useState(item.title);
    const [editStartTime, setEditStartTime] = useState(item.start_time);
    const [editSequenceInput, setEditSequenceInput] = useState(
      String(item.sequence_order)
    );
    const [editReplacementFile, setEditReplacementFile] = useState<File | null>(
      null
    );
    const [editDetectedDuration, setEditDetectedDuration] = useState<
      number | null
    >(null);
    const [editSelectedReusable, setEditSelectedReusable] =
      useState<ReusableAudioOption | null>(null);
    const [showEditReusablePicker, setShowEditReusablePicker] = useState(false);
    const [showEditManualUrl, setShowEditManualUrl] = useState(false);
    const [editManualUrl, setEditManualUrl] = useState(item.audio_url);
    const [editUploadProgress, setEditUploadProgress] = useState<number | null>(
      null
    );
    const [editUploadStage, setEditUploadStage] =
      useState<UploadProgressStage>('compressing');
    const [editError, setEditError] = useState<string | null>(null);
    const [isSavingEdit, setIsSavingEdit] = useState(false);
    const fileRequestIdRef = useRef(0);

    const handleSelectReplacementFile = async (
      e: React.ChangeEvent<HTMLInputElement>
    ) => {
      const file = e.target.files?.[0] ?? null;
      const reqId = ++fileRequestIdRef.current;
      setEditError(null);
      setEditReplacementFile(file);
      setEditDetectedDuration(null);
      if (file) {
        setEditSelectedReusable(null);
        setShowEditReusablePicker(false);
      }
      if (!file) return;
      const seconds = await detectLocalAudioDuration(file, 1800);
      if (fileRequestIdRef.current === reqId) {
        setEditDetectedDuration(seconds);
      }
    };

    const handleChooseEditReusable = useCallback(
      (option: ReusableAudioOption) => {
        setEditError(null);
        fileRequestIdRef.current += 1;
        setEditReplacementFile(null);
        setEditDetectedDuration(null);
        setEditSelectedReusable(option);
        setShowEditReusablePicker(false);
        setShowEditManualUrl(false);
      },
      []
    );

    const handleSave = async () => {
      setEditError(null);

      if (!editTitle.trim()) {
        setEditError('اسم الصلاة لا يمكن أن يكون فارغاً.');
        return;
      }

      if (!isValidStartTime(editStartTime)) {
        setEditError('الوقت غير صحيح — اختار ساعة ودقيقة بتوقيت مصر.');
        return;
      }

      setIsSavingEdit(true);
      setEditUploadProgress(null);

      try {
        let nextAudioUrl = item.audio_url;
        let nextAssetId = item.github_asset_id ?? null;
        let nextDuration = item.duration_seconds;

        if (editReplacementFile) {
          nextDuration =
            editDetectedDuration ??
            (await detectLocalAudioDuration(
              editReplacementFile,
              item.duration_seconds
            ));
          setEditUploadStage('compressing');
          setEditUploadProgress(0);
          // Do NOT pass oldAssetId/oldAudioUrl here: parent safely cleans up old asset
          // only after verifying 0 remaining references across all days & filler tracks.
          const uploaded = await uploadAudioToGithub({
            file: editReplacementFile,
            durationSeconds: nextDuration,
            onProgress: (pct, stage) => {
              setEditUploadStage(stage);
              setEditUploadProgress(pct);
            },
          });
          nextAudioUrl = uploaded.audio_url;
          nextAssetId = uploaded.github_asset_id;
          setEditUploadStage('saving');
          setEditUploadProgress(100);
        } else if (editSelectedReusable) {
          nextAudioUrl = editSelectedReusable.audio_url;
          nextAssetId = editSelectedReusable.github_asset_id ?? null;
          nextDuration = editSelectedReusable.duration_seconds;
        } else if (
          showEditManualUrl &&
          editManualUrl.trim() &&
          editManualUrl.trim() !== item.audio_url
        ) {
          const urlValidation = validateAndNormalizeTrackUrl(editManualUrl);
          if (!urlValidation.valid) {
            setEditError(
              urlValidation.error ||
                'من فضلك أدخل رابطاً صوتياً مباشراً ومؤمّناً.'
            );
            return;
          }
          nextAudioUrl = urlValidation.normalizedUrl;
          nextAssetId = null;
          nextDuration = await detectAudioDurationSeconds(
            nextAudioUrl,
            item.duration_seconds
          );
        }

        await onSave(item, {
          title: editTitle.trim(),
          start_time: editStartTime.trim(),
          sequence_order: parseSequenceOrder(editSequenceInput),
          audio_url: nextAudioUrl,
          github_asset_id: nextAssetId,
          duration_seconds: nextDuration,
        });

        onCancel();
      } catch (err) {
        setEditError(`تعذر تعديل الموعد: ${(err as Error).message}`);
      } finally {
        setIsSavingEdit(false);
        setEditUploadProgress(null);
      }
    };

    return (
      <li className="rounded-xl border-2 border-dial-glow/80 bg-mahogany-900/95 p-4 shadow-lg">
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-12">
          <div className="sm:col-span-12 md:col-span-5">
            <label
              htmlFor={`schedule-edit-title-${item.id}`}
              className="mb-1.5 block font-kufi text-xs font-bold text-brass-200"
            >
              اسم الصلاة
            </label>
            <input
              id={`schedule-edit-title-${item.id}`}
              name="editScheduleTitle"
              type="text"
              autoComplete="off"
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-brass-700 bg-mahogany-950 px-3 py-2 font-body text-base text-dial-cream focus:border-dial-glow focus:outline-none"
            />
          </div>

          <div className="sm:col-span-6 md:col-span-4">
            <label
              htmlFor={`schedule-edit-time-${item.id}`}
              className="mb-1.5 block font-kufi text-xs font-bold text-brass-200"
            >
              الميعاد (توقيت مصر)
            </label>
            <input
              id={`schedule-edit-time-${item.id}`}
              name="editScheduleStartTime"
              type="time"
              dir="ltr"
              value={editStartTime}
              onChange={(e) => setEditStartTime(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-brass-700 bg-mahogany-950 px-3 py-2 text-left font-kufi text-sm font-bold text-dial-cream focus:border-dial-glow focus:outline-none"
            />
          </div>

          <div className="sm:col-span-6 md:col-span-3">
            <label
              htmlFor={`schedule-edit-seq-${item.id}`}
              className="mb-1.5 block font-kufi text-xs font-bold text-brass-200"
            >
              الترتيب
            </label>
            <input
              id={`schedule-edit-seq-${item.id}`}
              name="editScheduleSequenceOrder"
              type="text"
              inputMode="numeric"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              dir="ltr"
              value={editSequenceInput}
              onChange={(e) => setEditSequenceInput(e.target.value)}
              onBlur={() =>
                setEditSequenceInput(
                  String(parseSequenceOrder(editSequenceInput))
                )
              }
              className="min-h-[44px] w-full rounded-xl border border-brass-700 bg-mahogany-950 px-3 py-2 text-center font-kufi text-sm font-bold text-dial-cream focus:border-dial-glow focus:outline-none"
            />
          </div>

          {/* Replace Audio File or Reuse Existing Audio */}
          <div className="space-y-2.5 sm:col-span-12">
            <input
              id={`schedule-edit-file-${item.id}`}
              name="editScheduleFile"
              type="file"
              accept={ACCEPTED_AUDIO_TYPES}
              onChange={(e) => void handleSelectReplacementFile(e)}
              className="sr-only"
            />

            <div className="flex flex-wrap items-center gap-2.5">
              <label
                htmlFor={`schedule-edit-file-${item.id}`}
                className="inline-flex min-h-[44px] shrink-0 cursor-pointer items-center gap-2 rounded-xl border border-brass-500/80 bg-mahogany-950 px-4 py-2 font-kufi text-xs font-bold text-dial-cream hover:border-dial-glow hover:bg-mahogany-800"
              >
                <Upload aria-hidden="true" className="h-4 w-4 text-brass-300" />
                <span>تغيير الملف الصوتي</span>
              </label>

              {reusableAudioOptions.length > 0 && (
                <button
                  type="button"
                  disabled={isSavingEdit}
                  onClick={() => setShowEditReusablePicker((prev) => !prev)}
                  className={`inline-flex min-h-[44px] shrink-0 cursor-pointer items-center gap-2 rounded-xl border px-3.5 py-2 font-kufi text-xs font-bold transition-colors ${
                    showEditReusablePicker || editSelectedReusable
                      ? 'border-dial-glow bg-dial-glow/15 text-dial-glow'
                      : 'border-brass-600/80 bg-mahogany-950 text-brass-200 hover:border-brass-400 hover:bg-mahogany-800'
                  }`}
                >
                  <Library aria-hidden="true" className="h-4 w-4" />
                  <span>اختيار من ملفات مرفوعة سابقاً</span>
                </button>
              )}

              <span className="min-w-0 break-words font-kufi text-xs leading-relaxed text-brass-300/90">
                {editReplacementFile
                  ? `${editReplacementFile.name} (${formatFileSizeArabicMb(editReplacementFile.size)}${
                      editDetectedDuration
                        ? ` — ${formatArabicDurationLabel(editDetectedDuration)}`
                        : ''
                    })`
                  : editSelectedReusable
                    ? `سيتم استخدام: «${editSelectedReusable.title}» (${formatArabicDurationLabel(editSelectedReusable.duration_seconds)})`
                    : `الملف الحالي محفوظ (${formatArabicDurationLabel(item.duration_seconds)})`}
              </span>
            </div>

            {showEditReusablePicker && (
              <ReusableAudioPicker
                idPrefix={`edit-schedule-${item.id}`}
                options={reusableAudioOptions}
                selectedAudioUrl={
                  editSelectedReusable?.audio_url ?? item.audio_url
                }
                previewingUrl={previewingUrl}
                onPreviewUrl={onPreviewUrl}
                onSelect={handleChooseEditReusable}
                onClose={() => setShowEditReusablePicker(false)}
              />
            )}

            {editUploadProgress !== null && (
              <div
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={editUploadProgress}
                className="space-y-1.5 rounded-xl border border-brass-500/75 bg-mahogany-950/90 p-3.5"
              >
                <div className="flex items-center justify-between font-kufi text-xs font-bold text-dial-glow">
                  <span>
                    {formatUploadStageArabicLabel(
                      editUploadStage,
                      editUploadProgress
                    )}
                  </span>
                  <span className="tabular-nums">
                    {toArabicDigits(editUploadProgress)}٪
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full border border-brass-700/70 bg-mahogany-900">
                  <div
                    className="h-full rounded-full brass-trim-horizontal transition-all duration-200"
                    style={{ width: `${editUploadProgress}%` }}
                  />
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                setShowEditManualUrl((prev) => {
                  const next = !prev;
                  if (next) {
                    setEditSelectedReusable(null);
                    setShowEditReusablePicker(false);
                  }
                  return next;
                });
              }}
              className="inline-flex cursor-pointer items-center gap-1.5 font-kufi text-[11px] font-semibold text-brass-300/75 hover:text-dial-glow hover:underline"
            >
              <Link2 aria-hidden="true" className="h-3.5 w-3.5" />
              <span>أو إدخال رابط صوتي مباشر يدوياً</span>
            </button>

            {showEditManualUrl && (
              <input
                id={`schedule-edit-url-${item.id}`}
                name="editScheduleManualUrl"
                type="url"
                inputMode="url"
                dir="ltr"
                autoComplete="off"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                value={editManualUrl}
                onChange={(e) => setEditManualUrl(e.target.value)}
                className="min-h-[42px] w-full rounded-xl border border-brass-700 bg-mahogany-950 px-3 py-2 text-left font-kufi text-xs text-dial-cream focus:border-dial-glow focus:outline-none"
              />
            )}
          </div>

          {editError && (
            <p
              role="alert"
              className="rounded-xl border border-red-500/60 bg-red-950/50 px-3.5 py-2.5 font-kufi text-xs font-semibold leading-relaxed text-red-200 sm:col-span-12"
            >
              {editError}
            </p>
          )}

          <div className="flex flex-wrap justify-end gap-2.5 pt-1 sm:col-span-12">
            <button
              type="button"
              disabled={isSavingEdit}
              onClick={onCancel}
              className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl border border-brass-700 bg-mahogany-800 px-4 font-kufi text-xs font-bold text-dial-cream hover:bg-mahogany-700 disabled:opacity-60"
            >
              <X aria-hidden="true" className="h-4 w-4" />
              <span>إلغاء</span>
            </button>

            <button
              type="button"
              disabled={isSavingEdit}
              onClick={() => void handleSave()}
              className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl border border-brass-200 brass-plate px-4 font-kufi text-xs font-bold text-mahogany-950 shadow-md disabled:opacity-60"
            >
              <Check aria-hidden="true" className="h-4 w-4" />
              <span>{isSavingEdit ? 'جارٍ الحفظ…' : 'حفظ التعديل'}</span>
            </button>
          </div>
        </div>
      </li>
    );
  }
);

EditScheduleItemRow.displayName = 'EditScheduleItemRow';

interface DailyScheduleManagerProps {
  weeklyItems: WeeklyScheduleItem[];
  selectedDow: DayOfWeek;
  todayCairoDow: DayOfWeek;
  onSelectDow: (dow: DayOfWeek) => void;
  previewingUrl: string | null;
  onPreviewUrl: (url: string) => void;
  onCreateItem: (
    input: Omit<WeeklyScheduleItem, 'id' | 'created_at'>
  ) => Promise<void>;
  onUpdateItem: (
    item: WeeklyScheduleItem,
    patch: Partial<Omit<WeeklyScheduleItem, 'id' | 'created_at'>>
  ) => Promise<void>;
  onTogglePinItem: (item: WeeklyScheduleItem) => Promise<void>;
  onDeleteItem: (item: WeeklyScheduleItem) => Promise<void>;
  onCopyDaySchedule: (
    sourceDow: DayOfWeek,
    targetDows: DayOfWeek[]
  ) => Promise<void>;
  onRebalanceDay: (
    dayOfWeek: DayOfWeek,
    preview: RebalanceDayResult
  ) => Promise<void>;
  onBatchUploadComplete: (
    summary: BatchUploadCompleteSummary
  ) => Promise<void>;
  onForceSyncToday: () => Promise<void>;
  isSyncingToday: boolean;
}

/**
 * Full 7-day recurring weekly schedule manager (Saturday–Friday, no calendar dates).
 * Reads/writes `public.weekly_schedule` filtered by `day_of_week`, with:
 *   1) Egyptian 7-day tab bar with today's live badge & per-day item counts
 *   2) Pin/Lock toggle per schedule card + One-click Day Auto-Distribute into free gaps
 *   3) Multi-file Batch Upload & Auto-Distribute modal + Single-item Auto-Slot mode
 *   4) Copy-day schedule modal to duplicate one day into other weekdays
 *   5) Reusable uploaded audio picker across all 7 days (zero re-uploads)
 *   6) Instant live propagation when editing today's Cairo day + manual sync button
 */
export const DailyScheduleManager: React.FC<DailyScheduleManagerProps> =
  React.memo(
    ({
      weeklyItems,
      selectedDow,
      todayCairoDow,
      onSelectDow,
      previewingUrl,
      onPreviewUrl,
      onCreateItem,
      onUpdateItem,
      onTogglePinItem,
      onDeleteItem,
      onCopyDaySchedule,
      onRebalanceDay,
      onBatchUploadComplete,
      onForceSyncToday,
      isSyncingToday,
    }) => {
      const [editingId, setEditingId] = useState<string | null>(null);
      const [togglingId, setTogglingId] = useState<string | null>(null);
      const [pinningId, setPinningId] = useState<string | null>(null);
      const [confirmDeleteItem, setConfirmDeleteItem] =
        useState<WeeklyScheduleItem | null>(null);
      const [isCopyModalOpen, setIsCopyModalOpen] = useState(false);
      const [isBatchModalOpen, setIsBatchModalOpen] = useState(false);
      const [isRebalanceModalOpen, setIsRebalanceModalOpen] = useState(false);

      // Reset open inline editor when switching days
      useEffect(() => {
        setEditingId(null);
      }, [selectedDow]);

      // Item counts per day of week (0..6) for day tabs & copy modal
      const dayCounts = useMemo(() => {
        const counts: Record<DayOfWeek, number> = {
          0: 0,
          1: 0,
          2: 0,
          3: 0,
          4: 0,
          5: 0,
          6: 0,
        };
        for (const item of weeklyItems) {
          counts[item.day_of_week] = (counts[item.day_of_week] ?? 0) + 1;
        }
        return counts;
      }, [weeklyItems]);

      // Unique previously-uploaded audio library across all 7 days
      const reusableAudioOptions = useMemo<ReusableAudioOption[]>(() => {
        const byUrl = new Map<
          string,
          {
            audio_url: string;
            title: string;
            github_asset_id: number | null;
            duration_seconds: number;
            daysSet: Set<DayOfWeek>;
          }
        >();

        for (const row of weeklyItems) {
          const url = row.audio_url.trim();
          if (!url) continue;
          const existing = byUrl.get(url);
          if (existing) {
            existing.daysSet.add(row.day_of_week);
            if (!existing.github_asset_id && row.github_asset_id) {
              existing.github_asset_id = row.github_asset_id;
            }
          } else {
            byUrl.set(url, {
              audio_url: url,
              title: row.title,
              github_asset_id: row.github_asset_id ?? null,
              duration_seconds: row.duration_seconds,
              daysSet: new Set<DayOfWeek>([row.day_of_week]),
            });
          }
        }

        return Array.from(byUrl.values())
          .map((entry) => ({
            audio_url: entry.audio_url,
            title: entry.title,
            github_asset_id: entry.github_asset_id,
            duration_seconds: entry.duration_seconds,
            daysUsed: EGYPTIAN_WEEK_DAYS.map((d) => d.dow).filter((dow) =>
              entry.daysSet.has(dow)
            ),
          }))
          .sort((a, b) => a.title.localeCompare(b.title, 'ar'));
      }, [weeklyItems]);

      const selectedDayItems = useMemo(
        () =>
          sortWeeklyScheduleItems(
            weeklyItems.filter((item) => item.day_of_week === selectedDow)
          ),
        [weeklyItems, selectedDow]
      );

      const activeSelectedCount = useMemo(
        () => selectedDayItems.filter((item) => item.is_active).length,
        [selectedDayItems]
      );

      const pinnedSelectedCount = useMemo(
        () =>
          selectedDayItems.filter((item) => item.is_active && item.is_pinned)
            .length,
        [selectedDayItems]
      );

      const rebalancePreview = useMemo(
        () => rebalanceUnpinnedItemsInDay(selectedDayItems),
        [selectedDayItems]
      );

      const isSelectedToday = selectedDow === todayCairoDow;
      const selectedDayName = getArabicDayName(selectedDow);

      const handleCancelEdit = useCallback(() => {
        setEditingId(null);
      }, []);

      const handleCancelDelete = useCallback(() => {
        setConfirmDeleteItem(null);
      }, []);

      const handleToggleActive = async (item: WeeklyScheduleItem) => {
        setTogglingId(item.id);
        try {
          await onUpdateItem(item, { is_active: !item.is_active });
        } finally {
          setTogglingId(null);
        }
      };

      const handleTogglePin = async (item: WeeklyScheduleItem) => {
        setPinningId(item.id);
        try {
          await onTogglePinItem(item);
        } finally {
          setPinningId(null);
        }
      };

      const handleConfirmCopy = useCallback(
        async (targetDows: DayOfWeek[]) => {
          await onCopyDaySchedule(selectedDow, targetDows);
        },
        [onCopyDaySchedule, selectedDow]
      );

      const handleConfirmRebalance = useCallback(async () => {
        await onRebalanceDay(selectedDow, rebalancePreview);
      }, [onRebalanceDay, selectedDow, rebalancePreview]);

      return (
        <div>
          {/* 7-Day Recurring Tab Bar (Egyptian Week: Saturday -> Friday, No Calendar Dates) */}
          <div
            role="tablist"
            aria-label="أيام الأسبوع المتكررة"
            className="mb-4 flex gap-2 overflow-x-auto pb-1.5 md:grid md:grid-cols-7 md:gap-2 md:overflow-visible md:pb-0"
          >
            {EGYPTIAN_WEEK_DAYS.map(({ dow, nameAr }) => {
              const isSelected = dow === selectedDow;
              const isToday = dow === todayCairoDow;
              const count = dayCounts[dow] ?? 0;

              return (
                <button
                  key={dow}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => onSelectDow(dow)}
                  className={`relative flex min-h-[70px] min-w-[98px] shrink-0 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border px-2 py-2 text-center transition-all md:min-w-0 ${
                    isSelected
                      ? 'border-dial-glow bg-gradient-to-b from-brass-500/30 via-mahogany-800 to-mahogany-950 text-dial-cream shadow-[0_0_16px_rgba(245,224,155,0.22),inset_0_1px_0_rgba(245,224,155,0.35)]'
                      : 'border-brass-700/70 bg-mahogany-950/80 text-brass-200/90 hover:border-brass-500 hover:bg-mahogany-900'
                  }`}
                >
                  <div className="flex items-center justify-center gap-1.5">
                    <span className="font-kufi text-sm font-bold leading-none">
                      {nameAr}
                    </span>
                    <span
                      className={`inline-flex min-w-[22px] items-center justify-center rounded-full px-1.5 py-0.5 font-kufi text-[10px] font-bold tabular-nums ${
                        count > 0
                          ? isSelected
                            ? 'bg-dial-glow text-mahogany-950'
                            : 'border border-brass-600/70 bg-mahogany-900 text-brass-200'
                          : 'border border-brass-800/70 bg-mahogany-950 text-brass-400/60'
                      }`}
                    >
                      {toArabicDigits(count)}
                    </span>
                  </div>

                  {isToday ? (
                    <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/60 bg-emerald-950/85 px-2 py-0.5 font-kufi text-[9px] font-bold leading-none text-emerald-300 shadow-sm">
                      <span
                        aria-hidden="true"
                        className="h-1.5 w-1.5 rounded-full bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.9)]"
                      />
                      <span>اليوم • على الهوا</span>
                    </span>
                  ) : (
                    <span className="font-kufi text-[10px] text-brass-300/60">
                      {count === 0 ? 'فارغ' : 'جدول متكرر'}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Selected Day Summary + Batch Upload + Auto-Distribute + Copy Day + Manual Today Sync Bar */}
          <div className="mb-4 flex flex-col gap-3 rounded-xl border border-brass-700/60 bg-mahogany-900/75 px-3.5 py-3">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-kufi text-sm font-bold text-dial-cream sm:text-base">
                جدول يوم {selectedDayName}
              </h3>

              <span className="rounded-lg border border-brass-700/75 bg-mahogany-950/90 px-2.5 py-0.5 font-kufi text-[11px] font-semibold text-brass-200">
                {toArabicDigits(activeSelectedCount)} مفعّل من{' '}
                {toArabicDigits(selectedDayItems.length)}
              </span>

              {pinnedSelectedCount > 0 && (
                <span className="inline-flex items-center gap-1 rounded-lg border border-amber-500/55 bg-amber-950/55 px-2.5 py-0.5 font-kufi text-[11px] font-bold text-amber-200">
                  <Pin aria-hidden="true" className="h-3 w-3 shrink-0" />
                  <span>{toArabicDigits(pinnedSelectedCount)} مثبّت</span>
                </span>
              )}

              {isSelectedToday ? (
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/55 bg-emerald-950/60 px-2.5 py-0.5 font-kufi text-[11px] font-bold text-emerald-200">
                  <Radio aria-hidden="true" className="h-3 w-3 shrink-0" />
                  <span>أي تعديل هنا يُحدّث البث المباشر فوراً</span>
                </span>
              ) : (
                <span className="font-kufi text-[11px] text-brass-300/80">
                  يبدأ بثه تلقائياً منتصف ليل يوم {selectedDayName} بتوقيت مصر
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setIsBatchModalOpen(true)}
                className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl border border-dial-glow/80 bg-dial-glow/15 px-3.5 py-1.5 font-kufi text-xs font-bold text-dial-glow transition-colors hover:bg-dial-glow/25"
              >
                <FolderUp
                  aria-hidden="true"
                  className="h-3.5 w-3.5 shrink-0"
                />
                <span>رفع متعدد وتوزيع تلقائي</span>
              </button>

              <button
                type="button"
                disabled={selectedDayItems.length === 0}
                onClick={() => setIsRebalanceModalOpen(true)}
                className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl border border-amber-500/70 bg-amber-950/45 px-3.5 py-1.5 font-kufi text-xs font-bold text-amber-200 transition-colors hover:border-amber-400 hover:bg-amber-900/55 disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Sparkles
                  aria-hidden="true"
                  className="h-3.5 w-3.5 shrink-0 text-amber-300"
                />
                <span>توزيع تلقائي للفراغات</span>
              </button>

              <button
                type="button"
                onClick={() => setIsCopyModalOpen(true)}
                className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl border border-brass-500/80 bg-mahogany-950 px-3.5 py-1.5 font-kufi text-xs font-bold text-dial-cream transition-colors hover:border-dial-glow hover:bg-mahogany-800"
              >
                <Copy
                  aria-hidden="true"
                  className="h-3.5 w-3.5 shrink-0 text-dial-glow"
                />
                <span>نسخ ليوم آخر</span>
              </button>

              {isSelectedToday && (
                <button
                  type="button"
                  disabled={isSyncingToday}
                  onClick={() => void onForceSyncToday()}
                  className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl border border-emerald-500/65 bg-emerald-950/60 px-3.5 py-1.5 font-kufi text-xs font-bold text-emerald-200 transition-colors hover:bg-emerald-900/70 disabled:opacity-60"
                >
                  <RefreshCw
                    aria-hidden="true"
                    className={`h-3.5 w-3.5 shrink-0 ${
                      isSyncingToday ? 'animate-spin' : ''
                    }`}
                  />
                  <span>
                    {isSyncingToday
                      ? 'جارٍ التحديث…'
                      : 'تحديث بث اليوم الآن'}
                  </span>
                </button>
              )}
            </div>
          </div>

          {/* Isolated Add New Scheduled Prayer Form */}
          <AddScheduleItemForm
            selectedDow={selectedDow}
            existingDayItems={selectedDayItems}
            reusableAudioOptions={reusableAudioOptions}
            previewingUrl={previewingUrl}
            onPreviewUrl={onPreviewUrl}
            onCreateItem={onCreateItem}
          />

          {/* Schedule List for Selected Weekday */}
          {selectedDayItems.length === 0 ? (
            <p className="rounded-xl border border-brass-700/40 bg-mahogany-950/60 px-4 py-6 text-center font-body text-base text-brass-200/80">
              لا توجد مواعيد مضافة ليوم {selectedDayName} بعد.. أضف أول موعد من
              الخانات فوق أو انسخ جدولاً من يوم آخر.
            </p>
          ) : (
            <ul className="space-y-3">
              {selectedDayItems.map((item) => {
                const isEditing = editingId === item.id;
                const isPreviewing = previewingUrl === item.audio_url;

                if (isEditing) {
                  return (
                    <EditScheduleItemRow
                      key={item.id}
                      item={item}
                      reusableAudioOptions={reusableAudioOptions}
                      previewingUrl={previewingUrl}
                      onPreviewUrl={onPreviewUrl}
                      onSave={onUpdateItem}
                      onCancel={handleCancelEdit}
                    />
                  );
                }

                return (
                  <li
                    key={item.id}
                    className={`flex flex-col gap-3 rounded-xl border px-3.5 py-3.5 transition-opacity sm:px-4 lg:flex-row lg:items-center lg:justify-between ${
                      item.is_active
                        ? 'border-brass-700/65 bg-mahogany-950/85'
                        : 'border-brass-800/40 bg-mahogany-950/45 opacity-65'
                    }`}
                  >
                    <div className="flex min-w-0 flex-1 items-start gap-3 sm:items-center">
                      <div
                        className={`flex shrink-0 flex-col items-center rounded-xl border px-2.5 py-1.5 text-center ${
                          item.is_pinned
                            ? 'border-amber-400/80 bg-amber-950/45 shadow-[0_0_12px_rgba(245,158,11,0.14)]'
                            : 'border-brass-700/75 bg-mahogany-900'
                        }`}
                      >
                        <span className="whitespace-nowrap font-kufi text-xs font-bold tabular-nums text-dial-glow">
                          {formatStartTimeArabic(item.start_time)}
                        </span>
                        <span className="whitespace-nowrap font-kufi text-[10px] text-brass-300/80">
                          رقم {toArabicDigits(item.sequence_order)}
                        </span>
                        {item.is_pinned && (
                          <span className="mt-1 inline-flex items-center gap-0.5 rounded-full border border-amber-400/70 bg-amber-500/20 px-1.5 py-0.5 font-kufi text-[9px] font-bold leading-none text-amber-200">
                            <Pin aria-hidden="true" className="h-2.5 w-2.5 shrink-0" />
                            <span>مثبّت</span>
                          </span>
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="break-words font-body text-base font-bold leading-snug text-dial-cream sm:text-lg">
                            {item.title}
                          </p>
                          {!item.is_active && (
                            <span className="whitespace-nowrap rounded-md border border-amber-500/50 bg-amber-950/50 px-2 py-0.5 font-kufi text-[10px] font-bold text-amber-200">
                              موقوف مؤقتاً
                            </span>
                          )}
                        </div>
                        <p className="mt-1 font-kufi text-[11px] leading-relaxed text-brass-300/80">
                          {formatArabicDurationLabel(item.duration_seconds)} —
                          ملف صوتي جاهز للبث
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap shrink-0 items-center gap-2">
                      <button
                        type="button"
                        disabled={pinningId === item.id}
                        aria-pressed={item.is_pinned}
                        onClick={() => void handleTogglePin(item)}
                        className={`inline-flex min-h-[42px] cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl border px-3 font-kufi text-xs font-bold transition-colors disabled:opacity-60 ${
                          item.is_pinned
                            ? 'border-amber-400/90 bg-amber-500/20 text-amber-200 shadow-[0_0_10px_rgba(245,158,11,0.18)] hover:bg-amber-500/30'
                            : 'border-brass-600/85 bg-mahogany-900 text-brass-200 hover:border-amber-400/65 hover:text-amber-200'
                        }`}
                      >
                        <Pin
                          aria-hidden="true"
                          className={`h-3.5 w-3.5 shrink-0 ${
                            item.is_pinned ? 'fill-amber-300 text-amber-300' : ''
                          }`}
                        />
                        <span>{item.is_pinned ? 'مثبّت' : 'تثبيت'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => onPreviewUrl(item.audio_url)}
                        aria-label={
                          isPreviewing
                            ? `إيقاف ${item.title}`
                            : `سماع ${item.title}`
                        }
                        className={`inline-flex min-h-[42px] cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl border px-3 font-kufi text-xs font-bold transition-colors ${
                          isPreviewing
                            ? 'border-dial-glow bg-dial-glow/20 text-dial-glow'
                            : 'border-brass-700 bg-mahogany-800 text-brass-200 hover:bg-mahogany-700'
                        }`}
                      >
                        {isPreviewing ? (
                          <Pause
                            aria-hidden="true"
                            className="h-3.5 w-3.5 shrink-0"
                          />
                        ) : (
                          <Play
                            aria-hidden="true"
                            className="h-3.5 w-3.5 shrink-0"
                          />
                        )}
                        <span>{isPreviewing ? 'إيقاف' : 'معاينة'}</span>
                      </button>

                      <button
                        type="button"
                        disabled={togglingId === item.id}
                        onClick={() => void handleToggleActive(item)}
                        className={`inline-flex min-h-[42px] cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl border px-3 font-kufi text-xs font-bold transition-colors ${
                          item.is_active
                            ? 'border-emerald-600/70 bg-emerald-950/50 text-emerald-200 hover:bg-emerald-900/60'
                            : 'border-amber-600/70 bg-amber-950/50 text-amber-200 hover:bg-amber-900/60'
                        }`}
                      >
                        <Power
                          aria-hidden="true"
                          className="h-3.5 w-3.5 shrink-0"
                        />
                        <span>{item.is_active ? 'مفعّل' : 'تفعيل'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setEditingId(item.id)}
                        className="inline-flex min-h-[42px] cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl border border-brass-600 bg-mahogany-800 px-3 font-kufi text-xs font-bold text-dial-cream hover:bg-mahogany-700"
                      >
                        <Edit3
                          aria-hidden="true"
                          className="h-3.5 w-3.5 shrink-0"
                        />
                        <span>تعديل</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setConfirmDeleteItem(item)}
                        aria-label={`حذف ${item.title}`}
                        className="inline-flex min-h-[42px] cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl border border-red-700/80 bg-red-950/75 px-3 font-kufi text-xs font-bold text-red-200 hover:bg-red-900"
                      >
                        <Trash2
                          aria-hidden="true"
                          className="h-3.5 w-3.5 shrink-0"
                        />
                        <span>حذف</span>
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {/* Multi-File Batch Upload & Auto-Distribute Modal (Portal) */}
          <BatchAudioUploadModal
            isOpen={isBatchModalOpen}
            selectedDow={selectedDow}
            existingDayItems={selectedDayItems}
            onClose={() => setIsBatchModalOpen(false)}
            onBatchComplete={onBatchUploadComplete}
          />

          {/* One-Click Day Auto-Distribute Confirmation Modal (Portal) */}
          <RebalanceDayModal
            isOpen={isRebalanceModalOpen}
            selectedDow={selectedDow}
            isSelectedToday={isSelectedToday}
            preview={rebalancePreview}
            onCancel={() => setIsRebalanceModalOpen(false)}
            onConfirm={handleConfirmRebalance}
          />

          {/* Copy Day Schedule Modal (Rendered in document.body Portal) */}
          <CopyDayScheduleModal
            isOpen={isCopyModalOpen}
            sourceDow={selectedDow}
            todayCairoDow={todayCairoDow}
            dayCounts={dayCounts}
            onCancel={() => setIsCopyModalOpen(false)}
            onConfirmCopy={handleConfirmCopy}
          />

          {/* Delete Confirmation Modal (Rendered in document.body Portal) */}
          <ConfirmDialogModal
            isOpen={Boolean(confirmDeleteItem)}
            titleId="delete-schedule-dialog-title"
            title="تأكيد حذف الموعد"
            description={
              confirmDeleteItem
                ? `هل تريد حذف «${confirmDeleteItem.title}» من جدول يوم ${selectedDayName}؟`
                : ''
            }
            onCancel={handleCancelDelete}
            onConfirm={async () => {
              if (!confirmDeleteItem) return;
              const target = confirmDeleteItem;
              await onDeleteItem(target);
              setConfirmDeleteItem(null);
            }}
          />
        </div>
      );
    }
  );

DailyScheduleManager.displayName = 'DailyScheduleManager';
