import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Edit3,
  FileAudio,
  Link2,
  Pause,
  Play,
  Plus,
  Power,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { ConfirmDialogModal } from '@/components/ConfirmDialogModal';
import { detectAudioDurationSeconds } from '@/lib/audioDuration';
import { validateAndNormalizeTrackUrl } from '@/lib/audioUrlHelper';
import { toArabicDigits } from '@/lib/cairoSchedule';
import {
  detectLocalAudioDuration,
  formatArabicDurationLabel,
  formatFileSizeArabicMb,
  formatUploadStageArabicLabel,
  uploadAudioToGithub,
  type UploadProgressStage,
} from '@/lib/githubAudioUpload';
import type { FillerTrack } from '@/types/radio';

const ACCEPTED_AUDIO_TYPES =
  'audio/mpeg,audio/mp3,audio/mp4,audio/m4a,audio/aac,audio/ogg,audio/wav,.mp3,.m4a,.ogg,.wav,.aac';

interface AddFillerTrackFormProps {
  onAddTrack: (
    input: Omit<FillerTrack, 'id' | 'created_at' | 'sort_order'>
  ) => Promise<void>;
}

/**
 * Isolated top-level form for adding a new between-prayers audio file.
 * Memoized at module scope so list reordering, previews, or deletions never
 * disturb active typing, IME composition, or clipboard paste.
 */
const AddFillerTrackForm: React.FC<AddFillerTrackFormProps> = React.memo(
  ({ onAddTrack }) => {
    const [title, setTitle] = useState('');
    const [selectedFile, setSelectedFile] = useState<File | null>(null);
    const [detectedDuration, setDetectedDuration] = useState<number | null>(
      null
    );
    const [showManualUrl, setShowManualUrl] = useState(false);
    const [manualAudioUrl, setManualAudioUrl] = useState('');
    const [uploadProgress, setUploadProgress] = useState<number | null>(null);
    const [uploadStage, setUploadStage] =
      useState<UploadProgressStage>('compressing');
    const [errorMsg, setErrorMsg] = useState<string | null>(null);
    const [isAdding, setIsAdding] = useState(false);

    const fileInputRef = useRef<HTMLInputElement | null>(null);
    const isTitleDirtyRef = useRef(false);
    const fileRequestIdRef = useRef(0);

    const liveUrlCheck = useMemo(() => {
      if (!showManualUrl || !manualAudioUrl.trim()) return null;
      return validateAndNormalizeTrackUrl(manualAudioUrl);
    }, [showManualUrl, manualAudioUrl]);

    const handleSelectFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0] ?? null;
      const reqId = ++fileRequestIdRef.current;
      setErrorMsg(null);
      setSelectedFile(file);
      setDetectedDuration(null);

      if (!file) return;
      if (!isTitleDirtyRef.current && !title.trim()) {
        const cleaned = file.name
          .replace(/\.[^.]+$/, '')
          .replace(/[-_]+/g, ' ')
          .trim();
        if (cleaned) setTitle(cleaned);
      }

      const seconds = await detectLocalAudioDuration(file, 180);
      if (fileRequestIdRef.current === reqId) {
        setDetectedDuration(seconds);
      }
    };

    const clearSelectedFile = () => {
      fileRequestIdRef.current += 1;
      setSelectedFile(null);
      setDetectedDuration(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    };

    const handleSubmit = async (e: React.FormEvent) => {
      e.preventDefault();
      setErrorMsg(null);

      if (!title.trim()) {
        setErrorMsg('من فضلك اكتب اسم الملف الصوتي أولاً.');
        return;
      }

      if (!selectedFile && (!showManualUrl || !manualAudioUrl.trim())) {
        setErrorMsg('من فضلك اختر ملفاً صوتياً من جهازك أولاً.');
        return;
      }

      setIsAdding(true);
      setUploadProgress(null);

      try {
        let finalAudioUrl = '';
        let finalAssetId: number | null = null;
        let finalDuration = detectedDuration ?? 180;

        if (selectedFile) {
          if (!detectedDuration) {
            finalDuration = await detectLocalAudioDuration(selectedFile, 180);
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
        } else {
          const urlValidation = validateAndNormalizeTrackUrl(manualAudioUrl);
          if (!urlValidation.valid) {
            setErrorMsg(
              urlValidation.error ||
                'من فضلك أدخل رابطاً صوتياً مباشراً ومؤمّناً.'
            );
            return;
          }
          finalAudioUrl = urlValidation.normalizedUrl;
          finalDuration = await detectAudioDurationSeconds(finalAudioUrl, 180);
        }

        await onAddTrack({
          title: title.trim(),
          audio_url: finalAudioUrl,
          github_asset_id: finalAssetId,
          duration_seconds: finalDuration,
          is_active: true,
        });

        isTitleDirtyRef.current = false;
        setTitle('');
        clearSelectedFile();
        setManualAudioUrl('');
        setShowManualUrl(false);
      } catch (err) {
        setErrorMsg(`تعذر حفظ الملف: ${(err as Error).message}`);
      } finally {
        setIsAdding(false);
        setUploadProgress(null);
      }
    };

    return (
      <form
        onSubmit={handleSubmit}
        className="mb-5 grid grid-cols-1 gap-3.5 rounded-xl border border-brass-700/60 bg-mahogany-950/75 p-4 sm:grid-cols-12 sm:items-end"
        noValidate
      >
        <div className="sm:col-span-12 lg:col-span-5">
          <label
            htmlFor="filler-track-title"
            className="mb-1.5 block font-kufi text-xs font-bold text-brass-200 sm:text-sm"
          >
            اسم الملف الصوتي
          </label>
          <input
            id="filler-track-title"
            name="fillerTrackTitle"
            type="text"
            autoComplete="off"
            value={title}
            onChange={(e) => {
              isTitleDirtyRef.current = e.target.value.length > 0;
              setTitle(e.target.value);
            }}
            placeholder="مثال: ترنيمة أو لحن للتسبحة أو عظة"
            className="min-h-[48px] w-full rounded-xl border border-brass-700/80 bg-mahogany-900 px-3.5 py-2 font-body text-base text-dial-cream placeholder:text-brass-300/35 focus:border-dial-glow focus:outline-none"
          />
        </div>

        <div className="sm:col-span-7 lg:col-span-4">
          <input
            ref={fileInputRef}
            id="filler-track-file"
            name="fillerTrackFile"
            type="file"
            accept={ACCEPTED_AUDIO_TYPES}
            onChange={(e) => void handleSelectFile(e)}
            className="sr-only"
          />
          <label
            htmlFor="filler-track-file"
            className="inline-flex min-h-[48px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-dashed border-brass-500/85 bg-mahogany-900 px-3.5 py-2 font-kufi text-xs font-bold text-dial-cream transition-colors hover:border-dial-glow hover:bg-mahogany-800 sm:text-sm"
          >
            <Upload
              aria-hidden="true"
              className="h-4 w-4 shrink-0 text-brass-300"
            />
            <span>
              {selectedFile ? 'تغيير الملف المختار' : 'رفع ملف صوتي من جهازك'}
            </span>
          </label>
        </div>

        <div className="sm:col-span-5 lg:col-span-3">
          <button
            type="submit"
            disabled={isAdding}
            className="inline-flex min-h-[48px] w-full cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-brass-200 brass-plate px-4 py-2 font-kufi text-sm font-bold text-mahogany-950 shadow-md transition-transform hover:scale-[1.01] active:scale-[0.99] disabled:opacity-60"
          >
            <Plus
              aria-hidden="true"
              className="h-4 w-4 shrink-0"
              strokeWidth={2.5}
            />
            <span>{isAdding ? 'جارٍ الرفع…' : 'إضافة للقائمة'}</span>
          </button>
        </div>

        {selectedFile && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-brass-600/70 bg-mahogany-900/95 px-3.5 py-2.5 sm:col-span-12">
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
                  {detectedDuration
                    ? ` — ${formatArabicDurationLabel(detectedDuration)}`
                    : ' — جارٍ قراءة المدة…'}
                </p>
              </div>
            </div>

            <button
              type="button"
              disabled={isAdding}
              onClick={clearSelectedFile}
              className="inline-flex min-h-[36px] cursor-pointer items-center gap-1 rounded-lg border border-brass-700 bg-mahogany-950 px-2.5 font-kufi text-[11px] font-bold text-brass-200 hover:bg-mahogany-800 disabled:opacity-50"
            >
              <X aria-hidden="true" className="h-3.5 w-3.5" />
              <span>إلغاء الملف</span>
            </button>
          </div>
        )}

        {uploadProgress !== null && (
          <div
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={uploadProgress}
            className="space-y-1.5 rounded-xl border border-brass-500/75 bg-mahogany-950/90 p-3 shadow-inner sm:col-span-12"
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

        {/* Secondary Collapsed Manual URL Toggle (Hidden by Default) */}
        <div className="sm:col-span-12">
          <button
            type="button"
            onClick={() => setShowManualUrl((prev) => !prev)}
            className="inline-flex cursor-pointer items-center gap-1.5 font-kufi text-[11px] font-semibold text-brass-300/80 underline-offset-4 hover:text-dial-glow hover:underline"
          >
            <Link2 aria-hidden="true" className="h-3.5 w-3.5" />
            <span>أو إدخال رابط صوتي مباشر يدوياً</span>
          </button>

          {showManualUrl && (
            <div className="mt-2 space-y-1.5">
              <input
                id="filler-track-url"
                name="fillerTrackManualAudioUrl"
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
              {!errorMsg && liveUrlCheck && (
                <p
                  role={liveUrlCheck.valid ? 'status' : 'alert'}
                  className={`font-kufi text-xs leading-relaxed ${
                    liveUrlCheck.valid
                      ? 'font-medium text-emerald-300/95'
                      : 'font-semibold text-amber-300'
                  }`}
                >
                  {liveUrlCheck.valid ? liveUrlCheck.hint : liveUrlCheck.error}
                </p>
              )}
            </div>
          )}
        </div>

        {errorMsg && (
          <p
            role="alert"
            className="rounded-xl border border-red-500/60 bg-red-950/50 px-3.5 py-2.5 font-kufi text-xs font-semibold leading-relaxed text-red-200 sm:col-span-12"
          >
            {errorMsg}
          </p>
        )}
      </form>
    );
  }
);

AddFillerTrackForm.displayName = 'AddFillerTrackForm';

interface EditFillerTrackRowProps {
  track: FillerTrack;
  onSave: (
    id: string,
    patch: Partial<Omit<FillerTrack, 'id' | 'created_at'>>
  ) => Promise<void>;
  onCancel: () => void;
}

/**
 * Isolated top-level inline editor row for a single between-prayers track.
 * Initializes draft state once on mount so parent list updates never wipe edits.
 */
const EditFillerTrackRow: React.FC<EditFillerTrackRowProps> = React.memo(
  ({ track, onSave, onCancel }) => {
    const [editTitle, setEditTitle] = useState(track.title);
    const [editReplacementFile, setEditReplacementFile] = useState<File | null>(
      null
    );
    const [editDetectedDuration, setEditDetectedDuration] = useState<
      number | null
    >(null);
    const [showEditManualUrl, setShowEditManualUrl] = useState(false);
    const [editManualUrl, setEditManualUrl] = useState(track.audio_url);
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
      if (!file) return;
      const seconds = await detectLocalAudioDuration(file, 180);
      if (fileRequestIdRef.current === reqId) {
        setEditDetectedDuration(seconds);
      }
    };

    const handleSave = async () => {
      setEditError(null);

      if (!editTitle.trim()) {
        setEditError('اسم الملف الصوتي لا يمكن أن يكون فارغاً.');
        return;
      }

      setIsSavingEdit(true);
      setEditUploadProgress(null);

      try {
        let nextAudioUrl = track.audio_url;
        let nextAssetId = track.github_asset_id ?? null;
        let nextDuration = track.duration_seconds;

        if (editReplacementFile) {
          nextDuration =
            editDetectedDuration ??
            (await detectLocalAudioDuration(
              editReplacementFile,
              track.duration_seconds
            ));
          setEditUploadStage('compressing');
          setEditUploadProgress(0);
          // Do NOT pass oldAssetId/oldAudioUrl here: parent safely cleans up old asset
          // only when reference count across weekly_schedule, daily_schedule, and filler_tracks is 0.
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
        } else if (
          showEditManualUrl &&
          editManualUrl.trim() &&
          editManualUrl.trim() !== track.audio_url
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
            track.duration_seconds
          );
        }

        await onSave(track.id, {
          title: editTitle.trim(),
          audio_url: nextAudioUrl,
          github_asset_id: nextAssetId,
          duration_seconds: nextDuration,
        });

        onCancel();
      } catch (err) {
        setEditError(`تعذر حفظ التعديل: ${(err as Error).message}`);
      } finally {
        setIsSavingEdit(false);
        setEditUploadProgress(null);
      }
    };

    return (
      <li className="rounded-xl border-2 border-dial-glow/80 bg-mahogany-900/95 p-4 shadow-lg">
        <div className="space-y-3.5">
          <div>
            <label
              htmlFor={`filler-edit-title-${track.id}`}
              className="mb-1.5 block font-kufi text-xs font-bold text-brass-200"
            >
              اسم الملف الصوتي
            </label>
            <input
              id={`filler-edit-title-${track.id}`}
              name="editFillerTrackTitle"
              type="text"
              autoComplete="off"
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-brass-700 bg-mahogany-950 px-3.5 py-2 font-body text-base text-dial-cream focus:border-dial-glow focus:outline-none"
            />
          </div>

          <div className="space-y-2.5">
            <input
              id={`filler-edit-file-${track.id}`}
              name="editFillerTrackFile"
              type="file"
              accept={ACCEPTED_AUDIO_TYPES}
              onChange={(e) => void handleSelectReplacementFile(e)}
              className="sr-only"
            />

            <div className="flex flex-wrap items-center gap-2.5">
              <label
                htmlFor={`filler-edit-file-${track.id}`}
                className="inline-flex min-h-[44px] shrink-0 cursor-pointer items-center gap-2 rounded-xl border border-brass-500/80 bg-mahogany-950 px-4 py-2 font-kufi text-xs font-bold text-dial-cream hover:border-dial-glow hover:bg-mahogany-800"
              >
                <Upload aria-hidden="true" className="h-4 w-4 text-brass-300" />
                <span>تغيير الملف الصوتي</span>
              </label>

              <span className="min-w-0 break-words font-kufi text-xs leading-relaxed text-brass-300/90">
                {editReplacementFile
                  ? `${editReplacementFile.name} (${formatFileSizeArabicMb(editReplacementFile.size)}${
                      editDetectedDuration
                        ? ` — ${formatArabicDurationLabel(editDetectedDuration)}`
                        : ''
                    })`
                  : `الملف الحالي محفوظ (${formatArabicDurationLabel(track.duration_seconds)})`}
              </span>
            </div>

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
              onClick={() => setShowEditManualUrl((prev) => !prev)}
              className="inline-flex cursor-pointer items-center gap-1.5 font-kufi text-[11px] font-semibold text-brass-300/75 hover:text-dial-glow hover:underline"
            >
              <Link2 aria-hidden="true" className="h-3.5 w-3.5" />
              <span>أو إدخال رابط صوتي مباشر يدوياً</span>
            </button>

            {showEditManualUrl && (
              <input
                id={`filler-edit-url-${track.id}`}
                name="editFillerTrackManualUrl"
                type="url"
                inputMode="url"
                dir="ltr"
                autoComplete="off"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                value={editManualUrl}
                onChange={(e) => setEditManualUrl(e.target.value)}
                placeholder="الصق الرابط الصوتي المباشر هنا"
                className="min-h-[42px] w-full rounded-xl border border-brass-700 bg-mahogany-950 px-3 py-2 text-left font-kufi text-xs text-dial-cream placeholder:text-right placeholder:text-brass-300/40 focus:border-dial-glow focus:outline-none"
              />
            )}
          </div>

          {editError && (
            <p
              role="alert"
              className="rounded-xl border border-red-500/60 bg-red-950/50 px-3.5 py-2.5 font-kufi text-xs font-semibold leading-relaxed text-red-200"
            >
              {editError}
            </p>
          )}

          <div className="flex flex-wrap justify-end gap-2.5 pt-1">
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

EditFillerTrackRow.displayName = 'EditFillerTrackRow';

interface FillerTracksManagerProps {
  tracks: FillerTrack[];
  previewingUrl: string | null;
  onPreviewUrl: (url: string) => void;
  onCreateTrack: (
    input: Omit<FillerTrack, 'id' | 'created_at'>
  ) => Promise<void>;
  onUpdateTrack: (
    id: string,
    patch: Partial<Omit<FillerTrack, 'id' | 'created_at'>>
  ) => Promise<void>;
  onReorderTracks: (orderedTracks: FillerTrack[]) => Promise<void>;
  onDeleteTrack: (track: FillerTrack) => Promise<void>;
}

/**
 * Full control manager for Between-Prayers Audio (`public.filler_tracks`):
 * 1) Direct file upload with local duration detection & antique-brass progress bar
 * 2) Inline title edit & audio file replacement (auto-cleans old asset)
 * 3) Active / Paused toggle without deleting
 * 4) Reorder controls (Move Up / Move Down updating sort_order in Supabase)
 * 5) In-studio audio preview & safe deletion with confirmation
 * 6) Clean Arabic empty state
 */
export const FillerTracksManager: React.FC<FillerTracksManagerProps> =
  React.memo(
    ({
      tracks,
      previewingUrl,
      onPreviewUrl,
      onCreateTrack,
      onUpdateTrack,
      onReorderTracks,
      onDeleteTrack,
    }) => {
      const [editingId, setEditingId] = useState<string | null>(null);
      const [togglingId, setTogglingId] = useState<string | null>(null);
      const [isReordering, setIsReordering] = useState(false);
      const [confirmDeleteItem, setConfirmDeleteItem] =
        useState<FillerTrack | null>(null);

      // Show ALL filler tracks (both active and temporarily paused) in exact sort_order
      const sortedTracks = useMemo(
        () =>
          [...tracks].sort((a, b) => {
            const orderDiff = a.sort_order - b.sort_order;
            if (orderDiff !== 0) return orderDiff;
            return (a.created_at ?? a.id).localeCompare(b.created_at ?? b.id);
          }),
        [tracks]
      );

      const maxOrderRef = useRef<number>(0);
      maxOrderRef.current = sortedTracks.reduce(
        (max, item) => Math.max(max, item.sort_order),
        0
      );

      const handleAddTrack = useCallback(
        async (
          input: Omit<FillerTrack, 'id' | 'created_at' | 'sort_order'>
        ) => {
          await onCreateTrack({
            ...input,
            sort_order: maxOrderRef.current + 1,
          });
        },
        [onCreateTrack]
      );

      const handleCancelEdit = useCallback(() => {
        setEditingId(null);
      }, []);

      const handleCancelDelete = useCallback(() => {
        setConfirmDeleteItem(null);
      }, []);

      const handleToggleActive = async (track: FillerTrack) => {
        setTogglingId(track.id);
        try {
          await onUpdateTrack(track.id, { is_active: !track.is_active });
        } finally {
          setTogglingId(null);
        }
      };

      const handleMoveTrack = async (index: number, direction: -1 | 1) => {
        const targetIndex = index + direction;
        if (
          targetIndex < 0 ||
          targetIndex >= sortedTracks.length ||
          isReordering
        ) {
          return;
        }

        const nextOrder = [...sortedTracks];
        const [moved] = nextOrder.splice(index, 1);
        nextOrder.splice(targetIndex, 0, moved);

        setIsReordering(true);
        try {
          await onReorderTracks(nextOrder);
        } finally {
          setIsReordering(false);
        }
      };

      return (
        <div>
          {/* Shared 7-Day Global Pool Clarity Badge */}
          <div className="mb-4 inline-flex items-center gap-2 rounded-xl border border-brass-600/70 bg-mahogany-900/85 px-3.5 py-2 font-kufi text-xs font-bold leading-relaxed text-dial-glow shadow-inner">
            <span
              aria-hidden="true"
              className="h-2 w-2 shrink-0 rounded-full bg-dial-glow shadow-[0_0_6px_rgba(245,224,155,0.8)]"
            />
            <span>
              فواصل عامة تعمل تلقائياً في أوقات الفراغ لجميع أيام الأسبوع (السبت – الجمعة)
            </span>
          </div>

          {/* Isolated Direct File Upload Add Form */}
          <AddFillerTrackForm onAddTrack={handleAddTrack} />

          {/* Clean Empty State or Ordered Track List */}
          {sortedTracks.length === 0 ? (
            <div className="rounded-xl border border-brass-700/50 bg-mahogany-950/70 px-5 py-7 text-center shadow-inner">
              <p className="font-body text-base font-semibold leading-relaxed text-brass-200/90 sm:text-lg">
                لا توجد ملفات مضافة بين الصلوات حالياً — اضغط على زر الرفع لإضافة أول ترنيمة أو عظة.
              </p>
            </div>
          ) : (
            <ul className="space-y-3">
              {sortedTracks.map((track, idx) => {
                const isEditing = editingId === track.id;
                const isPreviewing = previewingUrl === track.audio_url;

                if (isEditing) {
                  return (
                    <EditFillerTrackRow
                      key={track.id}
                      track={track}
                      onSave={onUpdateTrack}
                      onCancel={handleCancelEdit}
                    />
                  );
                }

                return (
                  <li
                    key={track.id}
                    className={`flex flex-col gap-3 rounded-xl border px-3.5 py-3.5 transition-opacity sm:px-4 lg:flex-row lg:items-center lg:justify-between ${
                      track.is_active
                        ? 'border-brass-700/65 bg-mahogany-950/85'
                        : 'border-brass-800/40 bg-mahogany-950/45 opacity-65'
                    }`}
                  >
                    <div className="flex min-w-0 flex-1 items-start gap-3 sm:items-center">
                      {/* Reorder Up / Down Controls */}
                      <div className="flex shrink-0 flex-col gap-1">
                        <button
                          type="button"
                          disabled={idx === 0 || isReordering}
                          onClick={() => void handleMoveTrack(idx, -1)}
                          aria-label={`تقديم ${track.title}`}
                          title="تقديم"
                          className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border border-brass-700/80 bg-mahogany-900 text-brass-300 transition-colors hover:border-brass-400 hover:bg-mahogany-800 disabled:cursor-not-allowed disabled:opacity-35"
                        >
                          <ArrowUp aria-hidden="true" className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={
                            idx === sortedTracks.length - 1 || isReordering
                          }
                          onClick={() => void handleMoveTrack(idx, 1)}
                          aria-label={`تأخير ${track.title}`}
                          title="تأخير"
                          className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border border-brass-700/80 bg-mahogany-900 text-brass-300 transition-colors hover:border-brass-400 hover:bg-mahogany-800 disabled:cursor-not-allowed disabled:opacity-35"
                        >
                          <ArrowDown
                            aria-hidden="true"
                            className="h-3.5 w-3.5"
                          />
                        </button>
                      </div>

                      <span className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-brass-700/75 bg-mahogany-900 font-kufi text-xs font-bold tabular-nums text-brass-300 sm:mt-0">
                        {toArabicDigits(idx + 1)}
                      </span>

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="break-words font-body text-base font-bold leading-snug text-dial-cream sm:text-lg">
                            {track.title}
                          </p>
                          {!track.is_active && (
                            <span className="whitespace-nowrap rounded-md border border-amber-500/50 bg-amber-950/50 px-2 py-0.5 font-kufi text-[10px] font-bold text-amber-200">
                              متوقف مؤقتاً
                            </span>
                          )}
                        </div>
                        <p className="mt-1 font-kufi text-[11px] leading-relaxed text-brass-300/80">
                          {formatArabicDurationLabel(track.duration_seconds)} — ملف صوتي جاهز للتشغيل
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap shrink-0 items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onPreviewUrl(track.audio_url)}
                        aria-label={
                          isPreviewing
                            ? `إيقاف ${track.title}`
                            : `سماع ${track.title}`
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
                        disabled={togglingId === track.id}
                        onClick={() => void handleToggleActive(track)}
                        className={`inline-flex min-h-[42px] cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl border px-3 font-kufi text-xs font-bold transition-colors ${
                          track.is_active
                            ? 'border-emerald-600/70 bg-emerald-950/50 text-emerald-200 hover:bg-emerald-900/60'
                            : 'border-amber-600/70 bg-amber-950/50 text-amber-200 hover:bg-amber-900/60'
                        }`}
                      >
                        <Power
                          aria-hidden="true"
                          className="h-3.5 w-3.5 shrink-0"
                        />
                        <span>{track.is_active ? 'مفعّل' : 'متوقف مؤقتاً'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setEditingId(track.id)}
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
                        onClick={() => setConfirmDeleteItem(track)}
                        aria-label={`حذف ${track.title}`}
                        className="inline-flex min-h-[42px] cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl border border-red-700/80 bg-red-950/75 px-3 font-kufi text-xs font-bold text-red-200 transition-colors hover:bg-red-900"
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

          {/* Delete Confirmation Modal (Rendered in document.body Portal) */}
          <ConfirmDialogModal
            isOpen={Boolean(confirmDeleteItem)}
            titleId="delete-filler-dialog-title"
            title="تأكيد الحذف"
            description={
              confirmDeleteItem
                ? `هل تريد حذف «${confirmDeleteItem.title}» من ملفات ما بين الصلوات؟`
                : ''
            }
            onCancel={handleCancelDelete}
            onConfirm={async () => {
              if (!confirmDeleteItem) return;
              const target = confirmDeleteItem;
              await onDeleteTrack(target);
              setConfirmDeleteItem(null);
            }}
          />
        </div>
      );
    }
  );

FillerTracksManager.displayName = 'FillerTracksManager';
