import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Clock,
  FileAudio,
  FolderUp,
  Loader2,
  Lock,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  computeEffectiveSlotSeconds,
  findAutoSlotsForNewTracks,
  formatEndTimeArabic,
  type PlacedAutoTrack,
  type UnplacedAutoTrack,
} from '@/lib/autoScheduleDistributor';
import { formatStartTimeArabic, toArabicDigits } from '@/lib/cairoSchedule';
import {
  detectLocalAudioDuration,
  formatArabicDurationLabel,
  formatFileSizeArabicMb,
  formatUploadStageArabicLabel,
  uploadAudioToGithub,
  type UploadProgressStage,
} from '@/lib/githubAudioUpload';
import {
  createWeeklyScheduleItem,
  getArabicDayName,
} from '@/lib/weeklyScheduleSync';
import type { DayOfWeek, WeeklyScheduleItem } from '@/types/radio';

const ACCEPTED_AUDIO_TYPES =
  'audio/mpeg,audio/mp3,audio/mp4,audio/m4a,audio/aac,audio/ogg,audio/wav,.mp3,.m4a,.ogg,.wav,.aac';

type QueueFileStatus =
  | 'analyzing'
  | 'ready'
  | 'uploading'
  | 'done'
  | 'error';

interface BatchQueueFile {
  id: string;
  file: File;
  title: string;
  durationSeconds: number | null;
  status: QueueFileStatus;
  progress: number;
  stage: UploadProgressStage;
  errorMessage?: string;
  assignedStartTime?: string;
  assignedEndTime?: string;
}

export interface BatchUploadCompleteSummary {
  dayOfWeek: DayOfWeek;
  savedCount: number;
  failedCount: number;
}

interface BatchAudioUploadModalProps {
  isOpen: boolean;
  selectedDow: DayOfWeek;
  existingDayItems: WeeklyScheduleItem[];
  onClose: () => void;
  onBatchComplete: (summary: BatchUploadCompleteSummary) => Promise<void>;
}

const cleanTitleFromFilename = (fileName: string): string => {
  const stripped = fileName
    .replace(/\.[^.]+$/, '')
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return stripped || 'فقرة صوتية';
};

const formatFreeSpaceArabic = (seconds: number): string => {
  const totalMinutes = Math.max(0, Math.floor(seconds / 60));
  if (totalMinutes === 0) return '٠ دقيقة';
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (hours === 0) {
    return `${toArabicDigits(mins)} دقيقة`;
  }
  const hourText =
    hours === 1
      ? 'ساعة'
      : hours === 2
        ? 'ساعتان'
        : hours <= 10
          ? `${toArabicDigits(hours)} ساعات`
          : `${toArabicDigits(hours)} ساعة`;
  if (mins === 0) return hourText;
  return `${hourText} و ${toArabicDigits(mins)} دقيقة`;
};

const createLocalQueueId = (): string => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `batch-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
};

/**
 * Dedicated RTL modal for selecting multiple audio files at once, inspecting their
 * auto-distributed time slots live before uploading, reordering/editing titles,
 * and uploading sequentially via GitHub Releases with zero mobile-RAM overload.
 */
export const BatchAudioUploadModal: React.FC<BatchAudioUploadModalProps> = ({
  isOpen,
  selectedDow,
  existingDayItems,
  onClose,
  onBatchComplete,
}) => {
  const [queue, setQueue] = useState<BatchQueueFile[]>([]);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadRunCompleted, setUploadRunCompleted] = useState(false);
  const [completedIndex, setCompletedIndex] = useState(0);
  const [totalToUpload, setTotalToUpload] = useState(0);
  const [globalError, setGlobalError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const isUploadingRef = useRef(isUploading);
  const onCloseRef = useRef(onClose);
  const mountedRef = useRef(true);
  isUploadingRef.current = isUploading;
  onCloseRef.current = onClose;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!isOpen) {
      setQueue([]);
      setIsUploading(false);
      setUploadRunCompleted(false);
      setCompletedIndex(0);
      setTotalToUpload(0);
      setGlobalError(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
      return;
    }

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isUploadingRef.current) {
        event.preventDefault();
        onCloseRef.current();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [isOpen]);

  const pinnedActiveCount = useMemo(
    () =>
      existingDayItems.filter((item) => item.is_active && item.is_pinned)
        .length,
    [existingDayItems]
  );

  // Live auto-slot calculation over all analyzed files in current queue order
  const slotPlan = useMemo(() => {
    const analyzable = queue.filter((q) => q.durationSeconds !== null);
    return findAutoSlotsForNewTracks(
      existingDayItems,
      analyzable.map((q) => ({
        id: q.id,
        title: q.title.trim() || cleanTitleFromFilename(q.file.name),
        durationSeconds: q.durationSeconds ?? 1800,
      }))
    );
  }, [existingDayItems, queue]);

  const placedById = useMemo(() => {
    const map = new Map<string, PlacedAutoTrack>();
    for (const p of slotPlan.placed) {
      map.set(p.id, p);
    }
    return map;
  }, [slotPlan.placed]);

  const unplacedById = useMemo(() => {
    const map = new Map<string, UnplacedAutoTrack>();
    for (const u of slotPlan.unplaced) {
      map.set(u.id, u);
    }
    return map;
  }, [slotPlan.unplaced]);

  const analyzingCount = useMemo(
    () => queue.filter((q) => q.status === 'analyzing').length,
    [queue]
  );

  const readyPlacedFiles = useMemo(
    () =>
      queue.filter(
        (q) =>
          q.status !== 'done' &&
          q.durationSeconds !== null &&
          placedById.has(q.id)
      ),
    [queue, placedById]
  );

  if (!isOpen || typeof document === 'undefined') {
    return null;
  }

  const selectedDayName = getArabicDayName(selectedDow);

  const handleFilesSelected = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
    if (files.length === 0) return;

    setGlobalError(null);
    setUploadRunCompleted(false);

    const newEntries: BatchQueueFile[] = files.map((file) => ({
      id: createLocalQueueId(),
      file,
      title: cleanTitleFromFilename(file.name),
      durationSeconds: null,
      status: 'analyzing',
      progress: 0,
      stage: 'compressing',
    }));

    setQueue((prev) => [...prev, ...newEntries]);

    // Analyze durations sequentially in lightweight metadata probes so mobile WebView stays snappy
    void (async () => {
      for (const entry of newEntries) {
        const seconds = await detectLocalAudioDuration(entry.file, 1800);
        if (!mountedRef.current) return;
        setQueue((prev) =>
          prev.map((item) =>
            item.id === entry.id
              ? {
                  ...item,
                  durationSeconds: seconds,
                  status: item.status === 'analyzing' ? 'ready' : item.status,
                }
              : item
          )
        );
      }
    })();
  };

  const handleTitleChange = (id: string, nextTitle: string) => {
    setQueue((prev) =>
      prev.map((item) => (item.id === id ? { ...item, title: nextTitle } : item))
    );
  };

  const handleMoveItem = (index: number, direction: -1 | 1) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= queue.length) return;
    setQueue((prev) => {
      const copy = [...prev];
      const [moved] = copy.splice(index, 1);
      copy.splice(targetIdx, 0, moved);
      return copy;
    });
  };

  const handleRemoveItem = (id: string) => {
    setQueue((prev) => prev.filter((item) => item.id !== id));
  };

  const handleRemoveAllUnplaced = () => {
    setQueue((prev) => prev.filter((item) => !unplacedById.has(item.id)));
  };

  const handleStartBatchUpload = async () => {
    if (isUploading || analyzingCount > 0 || readyPlacedFiles.length === 0) {
      return;
    }

    setGlobalError(null);
    setIsUploading(true);
    setUploadRunCompleted(false);

    // Freeze exact deterministic slot assignments at start so live state updates don't shift active uploads
    const uploadPlan = readyPlacedFiles
      .map((entry) => {
        const slot = placedById.get(entry.id);
        if (!slot) return null;
        return {
          entry,
          slot,
          finalTitle:
            entry.title.trim() || cleanTitleFromFilename(entry.file.name),
          finalDuration: entry.durationSeconds ?? 1800,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    setTotalToUpload(uploadPlan.length);
    setCompletedIndex(0);

    let savedCount = 0;
    let failedCount = 0;

    for (let idx = 0; idx < uploadPlan.length; idx += 1) {
      const task = uploadPlan[idx];
      setCompletedIndex(idx + 1);

      setQueue((prev) =>
        prev.map((q) =>
          q.id === task.entry.id
            ? {
                ...q,
                status: 'uploading',
                progress: 0,
                stage: 'compressing',
                errorMessage: undefined,
                assignedStartTime: task.slot.startTime,
                assignedEndTime: task.slot.endTime,
              }
            : q
        )
      );

      try {
        const uploaded = await uploadAudioToGithub({
          file: task.entry.file,
          durationSeconds: task.finalDuration,
          onProgress: (pct, stage) => {
            if (!mountedRef.current) return;
            setQueue((prev) =>
              prev.map((q) =>
                q.id === task.entry.id
                  ? { ...q, progress: pct, stage }
                  : q
              )
            );
          },
        });

        if (!mountedRef.current) return;
        setQueue((prev) =>
          prev.map((q) =>
            q.id === task.entry.id
              ? { ...q, progress: 100, stage: 'saving' }
              : q
          )
        );

        await createWeeklyScheduleItem({
          day_of_week: selectedDow,
          title: task.finalTitle,
          start_time: task.slot.startTime,
          sequence_order: task.slot.sequenceOrder,
          audio_url: uploaded.audio_url,
          github_asset_id: uploaded.github_asset_id,
          duration_seconds: task.finalDuration,
          is_active: true,
          is_pinned: false,
        });

        savedCount += 1;

        if (!mountedRef.current) return;
        setQueue((prev) =>
          prev.map((q) =>
            q.id === task.entry.id
              ? {
                  ...q,
                  status: 'done',
                  progress: 100,
                  stage: 'saving',
                  assignedStartTime: task.slot.startTime,
                  assignedEndTime: task.slot.endTime,
                }
              : q
          )
        );
      } catch (err) {
        failedCount += 1;
        const msg =
          err instanceof Error ? err.message : 'تعذر رفع أو حفظ هذا الملف.';
        if (!mountedRef.current) return;
        setQueue((prev) =>
          prev.map((q) =>
            q.id === task.entry.id
              ? {
                  ...q,
                  status: 'error',
                  errorMessage: msg,
                }
              : q
          )
        );
      }
    }

    try {
      if (savedCount > 0) {
        await onBatchComplete({
          dayOfWeek: selectedDow,
          savedCount,
          failedCount,
        });
      }
    } catch (err) {
      setGlobalError(
        `تم حفظ الملفات لكن تعذر تحديث بث اليوم: ${(err as Error).message}`
      );
    } finally {
      if (mountedRef.current) {
        setIsUploading(false);
        setUploadRunCompleted(true);
        if (savedCount > 0 && failedCount === 0 && slotPlan.unplaced.length === 0) {
          onCloseRef.current();
        }
      }
    }
  };

  const handleBackdropClick = (event: React.MouseEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget && !isUploading) {
      onClose();
    }
  };

  const overallPercent =
    totalToUpload > 0
      ? Math.min(100, Math.round((completedIndex / totalToUpload) * 100))
      : 0;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="batch-upload-modal-title"
      dir="rtl"
      onClick={handleBackdropClick}
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm sm:p-4"
    >
      <div className="relative z-[10000] flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border-2 border-brass-500 bg-mahogany-950 mahogany-cabinet text-right shadow-[0_24px_60px_rgba(0,0,0,0.95),inset_0_1px_0_rgba(245,224,155,0.2)]">
        {/* Modal Header */}
        <div className="flex items-start justify-between gap-3 border-b border-brass-700/50 px-4 py-4 sm:px-6">
          <div className="flex items-start gap-3">
            <span
              aria-hidden="true"
              className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-brass-500/80 bg-mahogany-900 text-dial-glow shadow-inner"
            >
              <FolderUp className="h-5 w-5" />
            </span>

            <div className="min-w-0">
              <h3
                id="batch-upload-modal-title"
                className="font-calligraphy text-2xl font-bold leading-snug text-dial-cream calligraphy-engraved"
              >
                رفع متعدد وتوزيع تلقائي — يوم {selectedDayName}
              </h3>
              <p className="mt-0.5 font-body text-xs leading-relaxed text-brass-200/90 sm:text-sm">
                اختر عدة ملفات صوتية مرة واحدة؛ سيحسب النظام أقرب الأماكن الفارغة تلقائياً بدون لمس الفقرات المثبّتة أو المواعيد الحالية.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={isUploading}
            onClick={onClose}
            aria-label="إغلاق"
            className="inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-brass-700/80 bg-mahogany-900 text-brass-300 hover:bg-mahogany-800 disabled:opacity-50"
          >
            <X aria-hidden="true" className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-6">
          {/* Summary Strip */}
          <div className="grid grid-cols-1 gap-2 rounded-xl border border-brass-700/60 bg-mahogany-900/85 p-3 sm:grid-cols-3">
            <div className="rounded-lg border border-brass-800/70 bg-mahogany-950/75 px-3 py-2">
              <p className="font-kufi text-[10px] text-brass-300/80">
                ملفات جاهزة للتوزيع
              </p>
              <p className="mt-0.5 font-kufi text-sm font-bold text-dial-glow tabular-nums">
                {toArabicDigits(readyPlacedFiles.length)} ملف
                {slotPlan.unplaced.length > 0 && (
                  <span className="mr-1.5 text-[11px] text-red-300">
                    ({toArabicDigits(slotPlan.unplaced.length)} لا يتسع)
                  </span>
                )}
              </p>
            </div>

            <div className="rounded-lg border border-brass-800/70 bg-mahogany-950/75 px-3 py-2">
              <p className="font-kufi text-[10px] text-brass-300/80">
                الفراغات المتبقية في اليوم
              </p>
              <p className="mt-0.5 font-kufi text-sm font-bold text-emerald-300">
                {formatFreeSpaceArabic(slotPlan.remainingFreeSeconds)}
              </p>
            </div>

            <div className="rounded-lg border border-amber-500/35 bg-amber-950/25 px-3 py-2">
              <p className="inline-flex items-center gap-1 font-kufi text-[10px] font-bold text-amber-200">
                <Lock aria-hidden="true" className="h-3 w-3 shrink-0" />
                <span>الفقرات المثبّتة محمية</span>
              </p>
              <p className="mt-0.5 font-kufi text-[11px] text-amber-100/85">
                {pinnedActiveCount > 0
                  ? `${toArabicDigits(pinnedActiveCount)} فقرة مثبّتة تبقى كما هي`
                  : 'المواعيد الحالية محفوظة بدون تغيير'}
              </p>
            </div>
          </div>

          {/* Multi-File Picker Button */}
          <div>
            <input
              ref={fileInputRef}
              id="batch-audio-multi-input"
              type="file"
              accept={ACCEPTED_AUDIO_TYPES}
              multiple
              disabled={isUploading}
              onChange={handleFilesSelected}
              className="sr-only"
            />
            <label
              htmlFor="batch-audio-multi-input"
              className={`flex min-h-[54px] w-full items-center justify-center gap-2.5 rounded-xl border-2 border-dashed px-4 py-3 font-kufi text-xs font-bold transition-colors sm:text-sm ${
                isUploading
                  ? 'cursor-not-allowed border-brass-800 bg-mahogany-950/60 text-brass-400/50'
                  : 'cursor-pointer border-brass-500/85 bg-mahogany-900/90 text-dial-cream hover:border-dial-glow hover:bg-mahogany-800'
              }`}
            >
              <Upload
                aria-hidden="true"
                className="h-4 w-4 shrink-0 text-dial-glow"
              />
              <span>
                {queue.length === 0
                  ? 'اختر ملفات صوتية متعددة من جهازك (MP3 / M4A / WAV)'
                  : 'إضافة ملفات صوتية أخرى إلى القائمة'}
              </span>
            </label>
          </div>

          {/* Overall Sequential Progress Strip during Upload */}
          {isUploading && totalToUpload > 0 && (
            <div className="space-y-2 rounded-xl border border-dial-glow/60 bg-mahogany-900/95 p-3.5 shadow-inner">
              <div className="flex items-center justify-between font-kufi text-xs font-bold text-dial-glow">
                <span className="inline-flex items-center gap-2">
                  <Loader2
                    aria-hidden="true"
                    className="h-4 w-4 animate-spin shrink-0"
                  />
                  <span>
                    جارٍ الرفع والتوزيع التتابعي ({toArabicDigits(completedIndex)} /{' '}
                    {toArabicDigits(totalToUpload)})
                  </span>
                </span>
                <span className="tabular-nums">
                  {toArabicDigits(overallPercent)}٪
                </span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full border border-brass-700/70 bg-mahogany-950">
                <div
                  className="h-full rounded-full brass-trim-horizontal transition-all duration-200"
                  style={{ width: `${overallPercent}%` }}
                />
              </div>
            </div>
          )}

          {/* Unplaced Files Warning Banner */}
          {!isUploading && slotPlan.unplaced.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-500/60 bg-red-950/45 px-3.5 py-2.5">
              <div className="flex items-start gap-2 text-red-200">
                <AlertTriangle
                  aria-hidden="true"
                  className="mt-0.5 h-4 w-4 shrink-0 text-red-300"
                />
                <p className="font-kufi text-xs leading-relaxed">
                  يوجد {toArabicDigits(slotPlan.unplaced.length)} ملف لا يتسع في الفراغات المتبقية ليوم {selectedDayName}. لن يتم رفع الملفات التي لا تتسع — يمكنك حذفها أو تغيير الترتيب.
                </p>
              </div>
              <button
                type="button"
                onClick={handleRemoveAllUnplaced}
                className="inline-flex min-h-[34px] cursor-pointer items-center gap-1 rounded-lg border border-red-400/70 bg-red-900/70 px-2.5 font-kufi text-[11px] font-bold text-red-100 hover:bg-red-800"
              >
                <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
                <span>إزالة الملفات التي لا تتسع</span>
              </button>
            </div>
          )}

          {/* Editable Queue Preview List */}
          {queue.length === 0 ? (
            <div className="rounded-xl border border-brass-700/45 bg-mahogany-900/50 px-4 py-8 text-center">
              <FileAudio
                aria-hidden="true"
                className="mx-auto mb-2.5 h-8 w-8 text-brass-400/65"
              />
              <p className="font-body text-sm text-brass-200/85 sm:text-base">
                اختر ٢ أو ٥ أو أكثر من الملفات الصوتية مرة واحدة، وسنحسب لك توقيت كل ملف تلقائياً في الأماكن الفارغة قبل البدء بالرفع.
              </p>
            </div>
          ) : (
            <ul className="space-y-2.5">
              {queue.map((entry, idx) => {
                const placed = placedById.get(entry.id);
                const unplaced = unplacedById.get(entry.id);
                const slotStart = entry.assignedStartTime ?? placed?.startTime;
                const slotEnd = entry.assignedEndTime ?? placed?.endTime;
                const slotMinutes =
                  entry.durationSeconds !== null
                    ? Math.round(
                        computeEffectiveSlotSeconds(entry.durationSeconds) / 60
                      )
                    : null;

                return (
                  <li
                    key={entry.id}
                    className={`rounded-xl border p-3 transition-colors ${
                      entry.status === 'done'
                        ? 'border-emerald-500/60 bg-emerald-950/30'
                        : entry.status === 'error' || unplaced
                          ? 'border-red-500/65 bg-red-950/35'
                          : entry.status === 'uploading'
                            ? 'border-dial-glow/85 bg-mahogany-900/95'
                            : 'border-brass-700/70 bg-mahogany-900/80'
                    }`}
                  >
                    <div className="flex flex-col gap-2.5 sm:flex-row sm:items-start sm:justify-between">
                      {/* Title Input + Meta */}
                      <div className="min-w-0 flex-1 space-y-2">
                        <div className="flex items-center gap-2">
                          <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-brass-600/80 bg-mahogany-950 font-kufi text-[11px] font-bold text-dial-glow tabular-nums">
                            {toArabicDigits(idx + 1)}
                          </span>

                          <input
                            type="text"
                            aria-label={`عنوان الملف ${idx + 1}`}
                            disabled={isUploading || entry.status === 'done'}
                            value={entry.title}
                            onChange={(e) =>
                              handleTitleChange(entry.id, e.target.value)
                            }
                            placeholder="اسم الصلاة أو الفقرة"
                            className="min-h-[38px] w-full rounded-lg border border-brass-700/80 bg-mahogany-950 px-3 py-1.5 font-body text-sm font-bold text-dial-cream focus:border-dial-glow focus:outline-none disabled:opacity-75"
                          />
                        </div>

                        {/* Metadata & Live Slot Row */}
                        <div className="flex flex-wrap items-center gap-2 pr-8 font-kufi text-[11px]">
                          <span className="text-brass-300/85">
                            {formatFileSizeArabicMb(entry.file.size)}
                          </span>

                          {entry.status === 'analyzing' ? (
                            <span className="inline-flex items-center gap-1 text-brass-200">
                              <Loader2
                                aria-hidden="true"
                                className="h-3 w-3 animate-spin"
                              />
                              <span>جارٍ قراءة المدة…</span>
                            </span>
                          ) : (
                            <span className="text-brass-200/90">
                              {formatArabicDurationLabel(
                                entry.durationSeconds ?? 1800
                              )}
                              {slotMinutes !== null
                                ? ` (حجز ${toArabicDigits(slotMinutes)} د)`
                                : ''}
                            </span>
                          )}

                          {slotStart && slotEnd && !unplaced && (
                            <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/55 bg-emerald-950/60 px-2 py-0.5 font-bold text-emerald-200 tabular-nums">
                              <Clock aria-hidden="true" className="h-3 w-3 shrink-0" />
                              <span>
                                {formatStartTimeArabic(slotStart)} ←{' '}
                                {formatEndTimeArabic(slotEnd)}
                              </span>
                            </span>
                          )}

                          {unplaced && entry.status !== 'done' && (
                            <span className="inline-flex items-center gap-1 rounded-md border border-red-400/70 bg-red-950/80 px-2 py-0.5 font-bold text-red-200">
                              <AlertTriangle
                                aria-hidden="true"
                                className="h-3 w-3 shrink-0"
                              />
                              <span>لا توجد مساحة كافية في اليوم</span>
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Status / Reorder & Remove Controls */}
                      <div className="flex shrink-0 items-center justify-end gap-1.5 pr-8 sm:pr-0">
                        {entry.status === 'done' ? (
                          <span className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/60 bg-emerald-950/75 px-2.5 py-1.5 font-kufi text-[11px] font-bold text-emerald-200">
                            <CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5" />
                            <span>تم الحفظ</span>
                          </span>
                        ) : entry.status === 'uploading' ? (
                          <span className="inline-flex items-center gap-1 rounded-lg border border-dial-glow/70 bg-dial-glow/15 px-2.5 py-1.5 font-kufi text-[11px] font-bold text-dial-glow tabular-nums">
                            <Loader2
                              aria-hidden="true"
                              className="h-3.5 w-3.5 animate-spin"
                            />
                            <span>{toArabicDigits(entry.progress)}٪</span>
                          </span>
                        ) : (
                          <>
                            <button
                              type="button"
                              disabled={isUploading || idx === 0}
                              onClick={() => handleMoveItem(idx, -1)}
                              aria-label="تحريك لأعلى"
                              className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-brass-700 bg-mahogany-950 text-brass-200 hover:bg-mahogany-800 disabled:cursor-not-allowed disabled:opacity-40"
                            >
                              <ArrowUp aria-hidden="true" className="h-3.5 w-3.5" />
                            </button>

                            <button
                              type="button"
                              disabled={isUploading || idx === queue.length - 1}
                              onClick={() => handleMoveItem(idx, 1)}
                              aria-label="تحريك لأسفل"
                              className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-brass-700 bg-mahogany-950 text-brass-200 hover:bg-mahogany-800 disabled:cursor-not-allowed disabled:opacity-40"
                            >
                              <ArrowDown aria-hidden="true" className="h-3.5 w-3.5" />
                            </button>

                            <button
                              type="button"
                              disabled={isUploading}
                              onClick={() => handleRemoveItem(entry.id)}
                              aria-label={`إزالة ${entry.title}`}
                              className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-red-700/75 bg-red-950/75 text-red-200 hover:bg-red-900 disabled:opacity-40"
                            >
                              <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Per-file Progress Bar when actively uploading */}
                    {entry.status === 'uploading' && (
                      <div className="mt-2.5 space-y-1 pr-8">
                        <div className="flex items-center justify-between font-kufi text-[11px] font-semibold text-dial-glow">
                          <span>
                            {formatUploadStageArabicLabel(
                              entry.stage,
                              entry.progress
                            )}
                          </span>
                          <span className="tabular-nums">
                            {toArabicDigits(entry.progress)}٪
                          </span>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-full border border-brass-700/70 bg-mahogany-950">
                          <div
                            className="h-full rounded-full brass-trim-horizontal transition-all duration-150"
                            style={{ width: `${entry.progress}%` }}
                          />
                        </div>
                      </div>
                    )}

                    {/* Per-file Error Message */}
                    {entry.status === 'error' && entry.errorMessage && (
                      <p
                        role="alert"
                        className="mt-2 pr-8 font-kufi text-[11px] font-semibold text-red-200"
                      >
                        خطأ: {entry.errorMessage}
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          {globalError && (
            <p
              role="alert"
              className="rounded-xl border border-red-500/60 bg-red-950/50 px-3.5 py-2.5 font-kufi text-xs font-semibold text-red-200"
            >
              {globalError}
            </p>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-brass-700/50 bg-mahogany-950/90 px-4 py-3.5 sm:px-6">
          <span className="font-kufi text-[11px] text-brass-300/85">
            {isUploading
              ? 'يرجى إبقاء الشاشة مفتوحة حتى انتهاء الرفع…'
              : uploadRunCompleted
                ? 'يمكنك إغلاق النافذة أو معالجة الملفات المتبقية.'
                : 'يتم الرفع ملفاً تلو الآخر حفاظاً على سرعة الهاتف.'}
          </span>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isUploading}
              onClick={onClose}
              className="inline-flex min-h-[44px] min-w-[88px] cursor-pointer items-center justify-center rounded-xl border border-brass-600 bg-mahogany-800 px-4 py-2 font-kufi text-xs font-bold text-dial-cream transition-colors hover:bg-mahogany-700 disabled:opacity-50 sm:text-sm"
            >
              {uploadRunCompleted ? 'إغلاق' : 'إلغاء'}
            </button>

            <button
              type="button"
              disabled={
                isUploading ||
                analyzingCount > 0 ||
                readyPlacedFiles.length === 0
              }
              onClick={() => void handleStartBatchUpload()}
              className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-brass-200 brass-plate px-5 py-2 font-kufi text-xs font-bold text-mahogany-950 shadow-md transition-transform hover:scale-[1.01] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-55 sm:text-sm"
            >
              {isUploading ? (
                <Loader2
                  aria-hidden="true"
                  className="h-4 w-4 animate-spin shrink-0"
                />
              ) : (
                <FolderUp aria-hidden="true" className="h-4 w-4 shrink-0" />
              )}
              <span>
                {isUploading
                  ? `جارٍ الرفع (${toArabicDigits(completedIndex)} / ${toArabicDigits(totalToUpload)})…`
                  : analyzingCount > 0
                    ? 'جارٍ قراءة مدة الملفات…'
                    : readyPlacedFiles.length === 0
                      ? 'اختر ملفات للتوزيع'
                      : `رفع وتوزيع الكل (${toArabicDigits(readyPlacedFiles.length)})`}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
