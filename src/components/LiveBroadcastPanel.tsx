import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Headphones,
  Save,
  VolumeX,
} from 'lucide-react';
import { MechanicalSwitch } from '@/components/MechanicalSwitch';
import { validateLiveStreamUrl } from '@/lib/audioUrlHelper';
import {
  buildReconnectStreamUrl,
  notifyRadioProgramUpdated,
  updateRadioState,
} from '@/lib/radioSync';
import type { RadioState } from '@/types/radio';

type StreamHealthStatus = 'idle' | 'checking' | 'ok' | 'failed';

interface LiveBroadcastPanelProps {
  radioState: RadioState;
  stopAudioSignal: number;
  onBeforeAudioTest: () => void;
  onRadioStateUpdated: (nextState: RadioState) => void;
  onNotice: (message: string) => void;
}

/**
 * Isolated Card 3 control panel for optional exceptional Live Broadcasts.
 * Keeps local draft inputs (`liveTitle`, `liveStreamUrl`) strictly decoupled
 * from parent re-renders and guarded via dirty/focus refs so remote hydration
 * or realtime updates never overwrite active typing or pasted URLs.
 */
export const LiveBroadcastPanel: React.FC<LiveBroadcastPanelProps> = React.memo(
  ({
    radioState,
    stopAudioSignal,
    onBeforeAudioTest,
    onRadioStateUpdated,
    onNotice,
  }) => {
    const [liveTitle, setLiveTitle] = useState<string>(radioState.live_title);
    const [liveStreamUrl, setLiveStreamUrl] = useState<string>(
      radioState.live_stream_url
    );
    const [liveFormError, setLiveFormError] = useState<string | null>(null);
    const [isUpdatingLive, setIsUpdatingLive] = useState<boolean>(false);

    const [streamHealthStatus, setStreamHealthStatus] =
      useState<StreamHealthStatus>('idle');
    const [streamHealthMessage, setStreamHealthMessage] = useState<
      string | null
    >(null);

    // Protect local edit buffers from ever being overwritten while the user is typing/pasting
    const isTitleDirtyRef = useRef<boolean>(false);
    const isUrlDirtyRef = useRef<boolean>(false);
    const isTitleFocusedRef = useRef<boolean>(false);
    const isUrlFocusedRef = useRef<boolean>(false);
    const liveTitleRef = useRef<string>(liveTitle);
    const liveStreamUrlRef = useRef<string>(liveStreamUrl);
    liveTitleRef.current = liveTitle;
    liveStreamUrlRef.current = liveStreamUrl;

    const streamCheckAudioRef = useRef<HTMLAudioElement | null>(null);
    const streamCheckTimerRef = useRef<number | null>(null);

    // Hydrate remote state into local inputs ONLY when the user has not edited or focused them
    useEffect(() => {
      if (!isTitleDirtyRef.current && !isTitleFocusedRef.current) {
        setLiveTitle(radioState.live_title);
      }
    }, [radioState.live_title]);

    useEffect(() => {
      if (!isUrlDirtyRef.current && !isUrlFocusedRef.current) {
        setLiveStreamUrl(radioState.live_stream_url);
      }
    }, [radioState.live_stream_url]);

    // Dedicated pre-broadcast private stream check audio element
    useEffect(() => {
      const audio = new Audio();
      audio.preload = 'none';
      streamCheckAudioRef.current = audio;

      return () => {
        if (streamCheckTimerRef.current !== null) {
          window.clearTimeout(streamCheckTimerRef.current);
          streamCheckTimerRef.current = null;
        }
        audio.pause();
        audio.removeAttribute('src');
        audio.load();
      };
    }, []);

    const stopStreamHealthCheck = useCallback((resetStatus = true) => {
      if (streamCheckTimerRef.current !== null) {
        window.clearTimeout(streamCheckTimerRef.current);
        streamCheckTimerRef.current = null;
      }
      const audio = streamCheckAudioRef.current;
      if (audio) {
        audio.onplaying = null;
        audio.onerror = null;
        audio.pause();
        audio.removeAttribute('src');
        audio.load();
      }
      if (resetStatus) {
        setStreamHealthStatus('idle');
        setStreamHealthMessage(null);
      }
    }, []);

    // Stop private health-check audio whenever the parent starts another preview or signs out
    useEffect(() => {
      if (stopAudioSignal > 0) {
        stopStreamHealthCheck(true);
      }
    }, [stopAudioSignal, stopStreamHealthCheck]);

    const liveUrlValidation = useMemo(() => {
      if (!liveStreamUrl.trim()) return null;
      return validateLiveStreamUrl(liveStreamUrl);
    }, [liveStreamUrl]);

    const handleTestLiveStreamHealth = useCallback(() => {
      setLiveFormError(null);

      if (streamHealthStatus === 'checking' || streamHealthStatus === 'ok') {
        stopStreamHealthCheck(true);
        return;
      }

      onBeforeAudioTest();

      const validation = validateLiveStreamUrl(liveStreamUrl);
      if (!validation.valid) {
        setLiveFormError(
          validation.error || 'من فضلك الصق رابط بث مباشر صحيح ومؤمّن.'
        );
        setStreamHealthStatus('failed');
        setStreamHealthMessage(
          validation.isInsecureHttp
            ? 'الرابط غير مؤمّن — يجب استخدام رابط البث المشفّر الآمن'
            : 'الرابط مش شغال أو البث لسا مبدأش من برنامج الإذاعة'
        );
        return;
      }

      const audio = streamCheckAudioRef.current;
      if (!audio) return;

      stopStreamHealthCheck(false);
      setStreamHealthStatus('checking');
      setStreamHealthMessage('جارٍ فحص صوت البث المباشر في الاستوديو…');

      let settled = false;

      const markSuccess = () => {
        if (settled) return;
        settled = true;
        if (streamCheckTimerRef.current !== null) {
          window.clearTimeout(streamCheckTimerRef.current);
          streamCheckTimerRef.current = null;
        }
        setStreamHealthStatus('ok');
        setStreamHealthMessage('الصوت واصل وصافي');
      };

      const markFailure = () => {
        if (settled) return;
        settled = true;
        stopStreamHealthCheck(false);
        setStreamHealthStatus('failed');
        setStreamHealthMessage(
          'الرابط مش شغال أو البث لسا مبدأش من برنامج الإذاعة'
        );
      };

      audio.removeAttribute('crossorigin');
      audio.onplaying = markSuccess;
      audio.onerror = markFailure;
      audio.src = buildReconnectStreamUrl(validation.normalizedUrl);

      streamCheckTimerRef.current = window.setTimeout(() => {
        markFailure();
      }, 9000);

      void audio.play().catch(() => {
        markFailure();
      });
    }, [
      liveStreamUrl,
      onBeforeAudioTest,
      stopStreamHealthCheck,
      streamHealthStatus,
    ]);

    const handleToggleLiveBroadcast = async (nextLive: boolean) => {
      setLiveFormError(null);

      const submittedTitle = liveTitle;
      const submittedUrl = liveStreamUrl;
      const validation = validateLiveStreamUrl(submittedUrl);

      if (nextLive && !validation.valid) {
        setLiveFormError(
          validation.error ||
            'من فضلك الصق رابط البث المباشر المؤمّن قبل تشغيل البث.'
        );
        return;
      }

      if (nextLive) {
        stopStreamHealthCheck(true);
        onBeforeAudioTest();
      }

      const safeUrl = validation.valid
        ? validation.normalizedUrl
        : submittedUrl.trim();

      setIsUpdatingLive(true);
      try {
        const updated = await updateRadioState({
          is_live: nextLive,
          live_title:
            submittedTitle.trim() || 'بث مباشر — راديو المنجلية الأرثوذكسية',
          live_stream_url: safeUrl,
        });
        // Clear dirty flags only if the user hasn't typed newer changes while saving
        if (liveTitleRef.current === submittedTitle) {
          isTitleDirtyRef.current = false;
        }
        if (liveStreamUrlRef.current === submittedUrl) {
          isUrlDirtyRef.current = false;
        }
        onRadioStateUpdated(updated);
        void notifyRadioProgramUpdated();
        onNotice(
          nextLive
            ? 'تم تفعيل وإظهار البث المباشر الآن في تطبيق الشعب.'
            : 'تم إيقاف البث المباشر.. عاد الراديو تلقائياً لجدول الصلوات اليومية.'
        );
      } catch (err) {
        onNotice(`حصل خطأ أثناء تحديث البث: ${(err as Error).message}`);
      } finally {
        setIsUpdatingLive(false);
      }
    };

    const handleSaveLiveDetails = async (e: React.FormEvent) => {
      e.preventDefault();
      setLiveFormError(null);

      const submittedTitle = liveTitle;
      const submittedUrl = liveStreamUrl;
      const validation = validateLiveStreamUrl(submittedUrl);

      if (!validation.valid) {
        setLiveFormError(
          validation.error || 'من فضلك الصق رابط البث المباشر المؤمّن.'
        );
        return;
      }

      setIsUpdatingLive(true);
      try {
        const updated = await updateRadioState({
          live_title:
            submittedTitle.trim() || 'بث مباشر — راديو المنجلية الأرثوذكسية',
          live_stream_url: validation.normalizedUrl,
        });
        if (liveTitleRef.current === submittedTitle) {
          isTitleDirtyRef.current = false;
          setLiveTitle(updated.live_title);
        }
        if (liveStreamUrlRef.current === submittedUrl) {
          isUrlDirtyRef.current = false;
          setLiveStreamUrl(updated.live_stream_url);
        }
        onRadioStateUpdated(updated);
        void notifyRadioProgramUpdated();
        onNotice('تم حفظ بيانات البث المباشر بنجاح.');
      } catch (err) {
        onNotice(`تعذر الحفظ: ${(err as Error).message}`);
      } finally {
        setIsUpdatingLive(false);
      }
    };

    return (
      <div className="grid grid-cols-1 items-center gap-5 rounded-2xl border border-brass-700/65 walnut-deck p-4 shadow-[inset_0_4px_14px_rgba(0,0,0,0.85)] md:grid-cols-12">
        <form
          onSubmit={handleSaveLiveDetails}
          className="space-y-3.5 md:col-span-8"
          noValidate
        >
          <div>
            <label
              htmlFor="live-title-input"
              className="mb-1.5 block font-kufi text-xs font-bold text-brass-200 sm:text-sm"
            >
              عنوان البث المباشر
            </label>
            <input
              id="live-title-input"
              name="liveTitle"
              type="text"
              autoComplete="off"
              value={liveTitle}
              onFocus={() => {
                isTitleFocusedRef.current = true;
              }}
              onBlur={() => {
                isTitleFocusedRef.current = false;
              }}
              onChange={(e) => {
                isTitleDirtyRef.current = true;
                setLiveTitle(e.target.value);
              }}
              placeholder="مثال: قداس الأحد المبارك / اجتماع الكنيسة المباشر"
              className="min-h-[48px] w-full rounded-xl border border-brass-700/80 bg-mahogany-950/90 px-3.5 py-2 font-body text-base text-dial-cream placeholder:text-brass-300/35 focus:border-dial-glow focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="live-url-input"
              className="mb-1.5 block font-kufi text-xs font-bold text-brass-200 sm:text-sm"
            >
              رابط البث المباشر المؤمّن
            </label>
            <input
              id="live-url-input"
              name="liveStreamUrl"
              type="url"
              inputMode="url"
              dir="ltr"
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={liveStreamUrl}
              onFocus={() => {
                isUrlFocusedRef.current = true;
              }}
              onBlur={() => {
                isUrlFocusedRef.current = false;
              }}
              onChange={(e) => {
                isUrlDirtyRef.current = true;
                setLiveFormError(null);
                if (streamHealthStatus !== 'idle') {
                  stopStreamHealthCheck(true);
                }
                setLiveStreamUrl(e.target.value);
              }}
              placeholder="الصق رابط البث المباشر المؤمّن هنا"
              className="min-h-[48px] w-full rounded-xl border border-brass-700/80 bg-mahogany-950/90 px-3.5 py-2 text-left font-kufi text-sm text-dial-cream placeholder:text-right placeholder:text-brass-300/40 focus:border-dial-glow focus:outline-none"
            />

            {liveUrlValidation?.isInsecureHttp && !liveFormError && (
              <div
                role="alert"
                className="mt-2 flex items-start gap-2 rounded-xl border border-amber-500/70 bg-amber-950/45 px-3 py-2 font-kufi text-xs font-semibold leading-relaxed text-amber-200"
              >
                <AlertTriangle
                  aria-hidden="true"
                  className="mt-0.5 h-4 w-4 shrink-0 text-amber-400"
                />
                <span>{liveUrlValidation.error}</span>
              </div>
            )}
          </div>

          {liveFormError && (
            <p
              role="alert"
              className="rounded-xl border border-red-500/60 bg-red-950/50 px-3 py-2 font-kufi text-xs font-semibold leading-relaxed text-red-200"
            >
              {liveFormError}
            </p>
          )}

          {streamHealthMessage && (
            <div
              role="status"
              aria-live="polite"
              className={`flex items-center gap-2.5 rounded-xl border px-3.5 py-2.5 font-kufi text-xs font-bold sm:text-sm ${
                streamHealthStatus === 'ok'
                  ? 'border-emerald-500/75 bg-emerald-950/50 text-emerald-200'
                  : streamHealthStatus === 'failed'
                    ? 'border-red-500/75 bg-red-950/55 text-red-200'
                    : 'border-brass-500/75 bg-mahogany-950/80 text-dial-glow'
              }`}
            >
              {streamHealthStatus === 'ok' ? (
                <CheckCircle2
                  aria-hidden="true"
                  className="h-4 w-4 shrink-0 text-emerald-400"
                />
              ) : streamHealthStatus === 'failed' ? (
                <AlertTriangle
                  aria-hidden="true"
                  className="h-4 w-4 shrink-0 text-red-400"
                />
              ) : (
                <Headphones
                  aria-hidden="true"
                  className="h-4 w-4 shrink-0 text-dial-glow"
                />
              )}
              <span>{streamHealthMessage}</span>
            </div>
          )}

          <div className="flex flex-col gap-2.5 pt-1 sm:flex-row sm:flex-wrap">
            <button
              type="button"
              onClick={handleTestLiveStreamHealth}
              className={`inline-flex min-h-[46px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl border px-4 py-2 font-kufi text-xs font-bold transition-colors sm:w-auto sm:text-sm ${
                streamHealthStatus === 'ok' ||
                streamHealthStatus === 'checking'
                  ? 'border-dial-glow bg-dial-glow/20 text-dial-glow hover:bg-dial-glow/30'
                  : 'border-brass-500/80 bg-mahogany-900 text-dial-cream hover:border-brass-300 hover:bg-mahogany-800'
              }`}
            >
              {streamHealthStatus === 'ok' ||
              streamHealthStatus === 'checking' ? (
                <VolumeX aria-hidden="true" className="h-4 w-4 shrink-0" />
              ) : (
                <Headphones aria-hidden="true" className="h-4 w-4 shrink-0" />
              )}
              <span>
                {streamHealthStatus === 'ok'
                  ? 'إيقاف اختبار الصوت'
                  : streamHealthStatus === 'checking'
                    ? 'إلغاء الفحص'
                    : 'اختبار صوت البث قبل الظهور للشعب'}
              </span>
            </button>

            <button
              type="submit"
              disabled={isUpdatingLive}
              className="inline-flex min-h-[46px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-brass-600 bg-mahogany-800 px-4 py-2 font-kufi text-xs font-bold text-brass-200 hover:bg-mahogany-700 disabled:opacity-60 sm:w-auto sm:text-sm"
            >
              <Save aria-hidden="true" className="h-4 w-4 shrink-0" />
              <span>حفظ بيانات البث</span>
            </button>
          </div>
        </form>

        {/* Mechanical Brass Optional Live Override Toggle */}
        <div className="flex flex-col items-center gap-3 md:col-span-4">
          <MechanicalSwitch
            id="optional-live-switch"
            checked={radioState.is_live}
            disabled={isUpdatingLive}
            onLabel="تفعيل وإظهار البث المباشر على الراديو"
            offLabel="البث المباشر مخفي (يعمل بجدول الصلوات)"
            onChange={(next) => void handleToggleLiveBroadcast(next)}
          />

          <button
            type="button"
            disabled={isUpdatingLive}
            onClick={() => void handleToggleLiveBroadcast(!radioState.is_live)}
            className={`min-h-[48px] w-full cursor-pointer rounded-xl border-2 px-4 py-2.5 font-kufi text-xs font-bold shadow-lg transition-transform active:scale-[0.98] disabled:opacity-60 sm:text-sm ${
              radioState.is_live
                ? 'border-red-400 bg-gradient-to-b from-red-700 to-red-950 text-dial-cream'
                : 'border-brass-200 brass-plate text-mahogany-950'
            }`}
          >
            {radioState.is_live
              ? 'إيقاف البث المباشر والعودة للجدول'
              : 'تفعيل وإظهار البث المباشر على الراديو'}
          </button>
        </div>
      </div>
    );
  }
);

LiveBroadcastPanel.displayName = 'LiveBroadcastPanel';
