import React, { useCallback, useEffect, useRef, useState } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import {
  BookOpen,
  ChevronDown,
  ChevronUp,
  LogOut,
} from 'lucide-react';
import { type BatchUploadCompleteSummary } from '@/components/BatchAudioUploadModal';
import { BrassCrestBadge } from '@/components/BrassCrestBadge';
import {
  BrassCornerProtector,
  JewelOnAirLight,
} from '@/components/BrassHardware';
import { CairoClockBadge } from '@/components/CairoClockBadge';
import { DailyScheduleManager } from '@/components/DailyScheduleManager';
import { FillerTracksManager } from '@/components/FillerTracksManager';
import { LiveBroadcastPanel } from '@/components/LiveBroadcastPanel';
import { StudioLoginGate } from '@/components/StudioLoginGate';
import {
  SEED_FILLER_TRACKS,
  SEED_RADIO_STATE,
} from '@/config/station';
import { type RebalanceDayResult } from '@/lib/autoScheduleDistributor';
import { toArabicDigits } from '@/lib/cairoSchedule';
import {
  createFillerTrack,
  deleteFillerTrack,
  fetchFillerTracks,
  fetchRadioState,
  notifyRadioProgramUpdated,
  reorderFillerTracks,
  updateFillerTrack,
  verifyChurchAdmin,
} from '@/lib/radioSync';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import {
  applyWeeklyDayTimes,
  copyWeeklyScheduleDay,
  createWeeklyScheduleItem,
  deleteGithubAudioAssetIfUnreferenced,
  deleteWeeklyScheduleItem,
  fetchAllWeeklySchedule,
  getArabicDayName,
  getCairoDayOfWeek,
  syncTodayScheduleFromWeekly,
  updateWeeklyScheduleItem,
} from '@/lib/weeklyScheduleSync';
import type {
  DayOfWeek,
  FillerTrack,
  RadioState,
  WeeklyScheduleItem,
} from '@/types/radio';

/**
 * Standalone Admin Broadcast Studio ("غرفة إذاعة راديو المنجلية الأرثوذكسية").
 * Designed for extreme simplicity in 3 vintage wooden cards:
 *   1. جدول الصلوات الأسبوعي المتكرر (Saturday–Friday, Full CRUD + Copy Day + Audio Reuse)
 *   2. ملفات أوقات الفراغ (Shared global loop between prayers for all 7 days)
 *   3. البث المباشر الاستثنائي (Optional Live Override, OFF by default)
 */
export const AdminStudioPage: React.FC = () => {
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [isCheckingAuth, setIsCheckingAuth] = useState<boolean>(
    isSupabaseConfigured
  );
  const [authError, setAuthError] = useState<string | null>(null);

  const [todayCairoDow, setTodayCairoDow] = useState<DayOfWeek>(() =>
    getCairoDayOfWeek()
  );
  const [selectedDow, setSelectedDow] = useState<DayOfWeek>(() =>
    getCairoDayOfWeek()
  );
  const [isSyncingToday, setIsSyncingToday] = useState<boolean>(false);

  const [radioState, setRadioState] = useState<RadioState>(SEED_RADIO_STATE);
  const [weeklySchedule, setWeeklySchedule] = useState<WeeklyScheduleItem[]>(
    []
  );
  const [fillerTracks, setFillerTracks] =
    useState<FillerTrack[]>(SEED_FILLER_TRACKS);
  const fillerTracksRef = useRef<FillerTrack[]>(fillerTracks);
  fillerTracksRef.current = fillerTracks;

  const verifiedUserIdRef = useRef<string | null>(null);
  const lastStudioRefreshAtRef = useRef<number>(0);
  const isRefreshingStudioRef = useRef<boolean>(false);

  // Collapsible Broadcast Guide
  const [isGuideOpen, setIsGuideOpen] = useState<boolean>(false);

  const [studioBanner, setStudioBanner] = useState<string | null>(null);
  const bannerTimerRef = useRef<number | null>(null);

  const [previewingUrl, setPreviewingUrl] = useState<string | null>(null);
  const previewingUrlRef = useRef<string | null>(null);
  previewingUrlRef.current = previewingUrl;
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const [stopLiveAudioSignal, setStopLiveAudioSignal] = useState<number>(0);

  // Keep today's Cairo weekday badge accurate across midnight while Studio stays open
  useEffect(() => {
    const timer = window.setInterval(() => {
      const nextDow = getCairoDayOfWeek();
      setTodayCairoDow((prev) => (prev === nextDow ? prev : nextDow));
    }, 30_000);
    return () => window.clearInterval(timer);
  }, []);

  // Verify Supabase Auth session AND membership in public.admin_users
  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) {
      setIsCheckingAuth(false);
      return;
    }

    let mounted = true;

    const verifySession = async (userId: string | null) => {
      if (!userId) {
        if (!mounted) return;
        verifiedUserIdRef.current = null;
        setIsAuthenticated(false);
        setIsCheckingAuth(false);
        return;
      }

      if (verifiedUserIdRef.current === userId) {
        if (mounted) {
          setIsCheckingAuth(false);
        }
        return;
      }

      const isAdmin = await verifyChurchAdmin(userId);
      if (!mounted) return;

      if (isAdmin) {
        verifiedUserIdRef.current = userId;
        setAuthError(null);
        setIsAuthenticated(true);
      } else {
        verifiedUserIdRef.current = null;
        setIsAuthenticated(false);
        setAuthError(
          'تم التعرف على الحساب لكنه غير مضاف في قائمة مشرفي غرفة الإذاعة. تواصل مع مسؤول الكنيسة لتفعيل الصلاحية.'
        );
        void supabase?.auth.signOut();
      }
      setIsCheckingAuth(false);
    };

    void supabase.auth.getSession().then(({ data }) => {
      void verifySession(data.session?.user?.id ?? null);
    });

    const { data: subscription } = supabase.auth.onAuthStateChange(
      (event, session) => {
        if (event === 'TOKEN_REFRESHED' && verifiedUserIdRef.current) {
          return;
        }
        void verifySession(session?.user?.id ?? null);
      }
    );

    return () => {
      mounted = false;
      subscription.subscription.unsubscribe();
    };
  }, []);

  // Hydrate Admin Studio data once authenticated AND silently sync across Laptop <-> Mobile
  // whenever the tab/app regains focus (throttled to max once per 5 seconds).
  useEffect(() => {
    if (!isAuthenticated) {
      return;
    }
    let mounted = true;
    const REFRESH_THROTTLE_MS = 5_000;

    const loadStudioData = async (force = false) => {
      const now = Date.now();
      if (isRefreshingStudioRef.current) return;
      if (!force && now - lastStudioRefreshAtRef.current < REFRESH_THROTTLE_MS) {
        return;
      }

      isRefreshingStudioRef.current = true;
      lastStudioRefreshAtRef.current = now;
      try {
        const [nextRadioState, nextWeekly, nextFillers] = await Promise.all([
          fetchRadioState(),
          fetchAllWeeklySchedule().catch(() => null),
          fetchFillerTracks(),
        ]);
        if (!mounted) return;
        setRadioState(nextRadioState);
        if (nextWeekly !== null) {
          setWeeklySchedule(nextWeekly);
        }
        setFillerTracks(nextFillers);
        const currentDow = getCairoDayOfWeek();
        setTodayCairoDow((prev) => (prev === currentDow ? prev : currentDow));
      } catch {
        // Silent background refresh failure should not disrupt active editing
      } finally {
        isRefreshingStudioRef.current = false;
      }
    };

    void loadStudioData(true);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void loadStudioData(false);
      }
    };

    const handleWindowFocus = () => {
      void loadStudioData(false);
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', handleWindowFocus);

    let capacitorListenerCleanup: (() => void) | null = null;
    if (Capacitor.isNativePlatform()) {
      void CapacitorApp.addListener('appStateChange', ({ isActive }) => {
        if (isActive) {
          void loadStudioData(false);
        }
      }).then((handle) => {
        if (!mounted) {
          void handle.remove();
        } else {
          capacitorListenerCleanup = () => {
            void handle.remove();
          };
        }
      });
    }

    return () => {
      mounted = false;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', handleWindowFocus);
      capacitorListenerCleanup?.();
    };
  }, [isAuthenticated]);

  // Audio preview element for schedule & filler tracks
  useEffect(() => {
    const audio = new Audio();
    audio.preload = 'auto';
    previewAudioRef.current = audio;

    const handleEnded = () => setPreviewingUrl(null);
    audio.addEventListener('ended', handleEnded);

    return () => {
      audio.removeEventListener('ended', handleEnded);
      audio.pause();
      audio.src = '';
    };
  }, []);

  useEffect(() => {
    return () => {
      if (bannerTimerRef.current !== null) {
        window.clearTimeout(bannerTimerRef.current);
        bannerTimerRef.current = null;
      }
    };
  }, []);

  const showNotice = useCallback((msg: string) => {
    if (bannerTimerRef.current !== null) {
      window.clearTimeout(bannerTimerRef.current);
    }
    setStudioBanner(msg);
    bannerTimerRef.current = window.setTimeout(() => {
      setStudioBanner((prev) => (prev === msg ? null : prev));
      bannerTimerRef.current = null;
    }, 5200);
  }, []);

  const stopPreview = useCallback(() => {
    const audio = previewAudioRef.current;
    if (audio) {
      audio.pause();
      audio.removeAttribute('src');
    }
    setPreviewingUrl(null);
  }, []);

  const handlePreviewUrl = useCallback(
    (url: string) => {
      setStopLiveAudioSignal((prev) => prev + 1);
      if (previewingUrlRef.current === url) {
        stopPreview();
        return;
      }
      const audio = previewAudioRef.current;
      if (!audio) return;
      const trimmed = url.trim();
      if (!trimmed) return;

      audio.removeAttribute('crossorigin');
      audio.src = trimmed;
      setPreviewingUrl(trimmed);
      void audio.play().catch(() => {
        showNotice('تعذّر تشغيل معاينة الرابط ده.. تأكد من صحة رابط الصوت.');
        setPreviewingUrl(null);
      });
    },
    [showNotice, stopPreview]
  );

  const handleRadioStateUpdated = useCallback((nextState: RadioState) => {
    setRadioState(nextState);
  }, []);

  const handleSignOut = useCallback(async () => {
    stopPreview();
    setStopLiveAudioSignal((prev) => prev + 1);
    verifiedUserIdRef.current = null;
    if (isSupabaseConfigured && supabase) {
      await supabase.auth.signOut();
    }
    setIsAuthenticated(false);
  }, [stopPreview]);

  const handleAdminAuthenticated = useCallback(() => {
    setAuthError(null);
    setIsAuthenticated(true);
  }, []);

  const handleEnterDemoMode = useCallback(() => {
    setIsAuthenticated(true);
  }, []);

  const handleCreateScheduleItem = useCallback(
    async (input: Omit<WeeklyScheduleItem, 'id' | 'created_at'>) => {
      await createWeeklyScheduleItem(input);
      const refreshed = await fetchAllWeeklySchedule();
      setWeeklySchedule(refreshed);

      const currentTodayDow = getCairoDayOfWeek();
      setTodayCairoDow(currentTodayDow);

      if (input.day_of_week === currentTodayDow) {
        await syncTodayScheduleFromWeekly(true);
        void notifyRadioProgramUpdated();
        showNotice('تم الحفظ وتحديث البث المباشر لليوم بنجاح');
      } else {
        showNotice(
          `تم الحفظ في جدول يوم ${getArabicDayName(input.day_of_week)} — سيبدأ بثه تلقائياً في موعده`
        );
      }
    },
    [showNotice]
  );

  const handleUpdateScheduleItem = useCallback(
    async (
      previousItem: WeeklyScheduleItem,
      patch: Partial<Omit<WeeklyScheduleItem, 'id' | 'created_at'>>
    ) => {
      const updated = await updateWeeklyScheduleItem(previousItem.id, patch);
      const refreshed = await fetchAllWeeklySchedule();
      setWeeklySchedule(refreshed);

      const currentTodayDow = getCairoDayOfWeek();
      setTodayCairoDow(currentTodayDow);

      if (updated.day_of_week === currentTodayDow) {
        await syncTodayScheduleFromWeekly(true);
        void notifyRadioProgramUpdated();
        showNotice('تم الحفظ وتحديث البث المباشر لليوم بنجاح');
      } else {
        showNotice(
          `تم الحفظ في جدول يوم ${getArabicDayName(updated.day_of_week)} — سيبدأ بثه تلقائياً في موعده`
        );
      }

      // Safe shared-audio cleanup: only delete replaced remote asset if 0 rows still reference it
      if (
        patch.audio_url &&
        patch.audio_url.trim() !== previousItem.audio_url.trim()
      ) {
        void deleteGithubAudioAssetIfUnreferenced(
          previousItem.github_asset_id,
          previousItem.audio_url
        );
      }
    },
    [showNotice]
  );

  const handleTogglePinScheduleItem = useCallback(
    async (item: WeeklyScheduleItem) => {
      const nextPinned = !item.is_pinned;

      // Optimistic UI update
      setWeeklySchedule((prev) =>
        prev.map((row) =>
          row.id === item.id ? { ...row, is_pinned: nextPinned } : row
        )
      );

      try {
        const updated = await updateWeeklyScheduleItem(item.id, {
          is_pinned: nextPinned,
        });
        setWeeklySchedule((prev) =>
          prev.map((row) => (row.id === item.id ? updated : row))
        );
        showNotice(
          nextPinned
            ? `تم تثبيت موعد الفقرة «${item.title}»`
            : `تم إلغاء التثبيت عن «${item.title}»`
        );
      } catch (err) {
        // Rollback optimistic update on failure
        setWeeklySchedule((prev) =>
          prev.map((row) =>
            row.id === item.id ? { ...row, is_pinned: item.is_pinned } : row
          )
        );
        showNotice(`تعذر تحديث حالة التثبيت: ${(err as Error).message}`);
      }
    },
    [showNotice]
  );

  const handleRebalanceDay = useCallback(
    async (dayOfWeek: DayOfWeek, preview: RebalanceDayResult) => {
      const changedPayload = preview.updates
        .filter((u) => u.changed)
        .map((u) => ({
          id: u.id,
          start_time: u.newStartTime,
          sequence_order: u.newSequenceOrder,
        }));

      if (changedPayload.length === 0) {
        showNotice('جميع الفقرات مرتّبة بالفعل في الأماكن الفارغة.');
        return;
      }

      const result = await applyWeeklyDayTimes(dayOfWeek, changedPayload);
      const refreshed = await fetchAllWeeklySchedule();
      setWeeklySchedule(refreshed);

      const currentTodayDow = getCairoDayOfWeek();
      setTodayCairoDow(currentTodayDow);

      if (result.synced_today) {
        void notifyRadioProgramUpdated();
        showNotice(
          `تم التوزيع التلقائي لـ ${toArabicDigits(result.updated_count)} فقرة وتحديث بث اليوم بنجاح`
        );
      } else {
        showNotice(
          `تم التوزيع التلقائي لـ ${toArabicDigits(result.updated_count)} فقرة في جدول يوم ${getArabicDayName(dayOfWeek)} بنجاح`
        );
      }
    },
    [showNotice]
  );

  const handleBatchUploadComplete = useCallback(
    async (summary: BatchUploadCompleteSummary) => {
      const refreshed = await fetchAllWeeklySchedule();
      setWeeklySchedule(refreshed);

      const currentTodayDow = getCairoDayOfWeek();
      setTodayCairoDow(currentTodayDow);

      const isToday = summary.dayOfWeek === currentTodayDow;
      if (isToday && summary.savedCount > 0) {
        await syncTodayScheduleFromWeekly(true);
        void notifyRadioProgramUpdated();
      }

      const failSuffix =
        summary.failedCount > 0
          ? ` (تعذر رفع ${toArabicDigits(summary.failedCount)} ملف)`
          : '';

      if (isToday) {
        showNotice(
          `تم رفع وتوزيع ${toArabicDigits(summary.savedCount)} ملف تلقائياً وتحديث البث المباشر لليوم بنجاح${failSuffix}`
        );
      } else {
        showNotice(
          `تم رفع وتوزيع ${toArabicDigits(summary.savedCount)} ملف تلقائياً في جدول يوم ${getArabicDayName(summary.dayOfWeek)} بنجاح${failSuffix}`
        );
      }
    },
    [showNotice]
  );

  const handleDeleteScheduleItem = useCallback(
    async (item: WeeklyScheduleItem) => {
      await deleteWeeklyScheduleItem(item.id);
      setWeeklySchedule((prev) => prev.filter((row) => row.id !== item.id));

      const currentTodayDow = getCairoDayOfWeek();
      setTodayCairoDow(currentTodayDow);

      if (item.day_of_week === currentTodayDow) {
        // Sync daily_schedule FIRST so reference-count check sees the updated daily_schedule
        await syncTodayScheduleFromWeekly(true);
        void notifyRadioProgramUpdated();
        showNotice('تم الحذف وتحديث البث المباشر لليوم بنجاح');
      } else {
        showNotice(
          `تم الحذف من جدول يوم ${getArabicDayName(item.day_of_week)} — لن يتأثر بث اليوم`
        );
      }

      // CRITICAL SHARED-AUDIO SAFETY: only delete GitHub Release file if ref count across
      // weekly_schedule, daily_schedule, and filler_tracks is strictly 0
      void deleteGithubAudioAssetIfUnreferenced(
        item.github_asset_id,
        item.audio_url
      );
    },
    [showNotice]
  );

  const handleCopyDaySchedule = useCallback(
    async (sourceDow: DayOfWeek, targetDows: DayOfWeek[]) => {
      const result = await copyWeeklyScheduleDay(sourceDow, targetDows);
      const refreshed = await fetchAllWeeklySchedule();
      setWeeklySchedule(refreshed);

      const currentTodayDow = getCairoDayOfWeek();
      setTodayCairoDow(currentTodayDow);

      if (result.synced_today) {
        void notifyRadioProgramUpdated();
        showNotice('تم نسخ الجدول وتحديث البث المباشر لليوم بنجاح');
      } else {
        showNotice(
          `تم نسخ جدول يوم ${getArabicDayName(sourceDow)} إلى الأيام المختارة بنجاح — سيبدأ بثها تلقائياً في مواعيدها`
        );
      }

      // Safely clean up any replaced target-day audio assets whose reference count dropped to 0
      if (result.replaced_assets.length > 0) {
        void Promise.all(
          result.replaced_assets.map((asset) =>
            deleteGithubAudioAssetIfUnreferenced(
              asset.github_asset_id,
              asset.audio_url
            )
          )
        );
      }
    },
    [showNotice]
  );

  const handleForceSyncToday = useCallback(async () => {
    if (isSyncingToday) return;
    setIsSyncingToday(true);
    try {
      await syncTodayScheduleFromWeekly(true);
      void notifyRadioProgramUpdated();
      const currentTodayDow = getCairoDayOfWeek();
      setTodayCairoDow(currentTodayDow);
      showNotice(
        `تم تحديث البث المباشر لليوم (${getArabicDayName(currentTodayDow)}) بنجاح`
      );
    } catch (err) {
      showNotice(`تعذر تحديث بث اليوم: ${(err as Error).message}`);
    } finally {
      setIsSyncingToday(false);
    }
  }, [isSyncingToday, showNotice]);

  const handleCreateFillerTrack = useCallback(
    async (input: Omit<FillerTrack, 'id' | 'created_at'>) => {
      const created = await createFillerTrack(input);
      const refreshed = await fetchFillerTracks();
      setFillerTracks(refreshed);
      void notifyRadioProgramUpdated();
      showNotice(`تمت إضافة "${created.title}" إلى ملفات ما بين الصلوات.`);
    },
    [showNotice]
  );

  const handleUpdateFillerTrack = useCallback(
    async (
      id: string,
      patch: Partial<Omit<FillerTrack, 'id' | 'created_at'>>
    ) => {
      const previous = fillerTracksRef.current.find((t) => t.id === id) ?? null;
      const updated = await updateFillerTrack(id, patch);
      const refreshed = await fetchFillerTracks();
      setFillerTracks(refreshed);
      void notifyRadioProgramUpdated();
      showNotice(`تم تحديث "${updated.title}" بنجاح.`);

      if (
        previous &&
        patch.audio_url &&
        patch.audio_url.trim() !== previous.audio_url.trim()
      ) {
        void deleteGithubAudioAssetIfUnreferenced(
          previous.github_asset_id,
          previous.audio_url
        );
      }
    },
    [showNotice]
  );

  const handleReorderFillerTracks = useCallback(
    async (ordered: FillerTrack[]) => {
      setFillerTracks(ordered);
      try {
        const saved = await reorderFillerTracks(ordered);
        setFillerTracks(saved);
        void notifyRadioProgramUpdated();
        showNotice('تم حفظ الترتيب الجديد لملفات ما بين الصلوات.');
      } catch (err) {
        showNotice(`تعذر حفظ الترتيب: ${(err as Error).message}`);
      }
    },
    [showNotice]
  );

  const handleDeleteFillerTrack = useCallback(
    async (track: FillerTrack) => {
      await deleteFillerTrack(track.id);
      setFillerTracks((prev) => prev.filter((item) => item.id !== track.id));
      void notifyRadioProgramUpdated();
      showNotice('تم حذف الملف الصوتي من قائمة ما بين الصلوات.');

      // Shared-audio safety: delete from GitHub Releases only when unreferenced everywhere
      void deleteGithubAudioAssetIfUnreferenced(
        track.github_asset_id,
        track.audio_url
      );
    },
    [showNotice]
  );

  if (isCheckingAuth) {
    return (
      <div className="flex min-h-dvh items-center justify-center p-6">
        <p className="font-kufi text-base text-dial-cream">
          جارٍ تجهيز غرفة إذاعة راديو المنجلية الأرثوذكسية…
        </p>
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <StudioLoginGate
        stationName={radioState.station_name}
        logoUrl={radioState.logo_url}
        externalError={authError}
        onAdminAuthenticated={handleAdminAuthenticated}
        onEnterDemoMode={handleEnterDemoMode}
      />
    );
  }

  return (
    <div className="relative min-h-dvh px-3 pb-12 pt-4 sm:px-6 sm:pt-6">
      <div aria-hidden="true" className="grain-overlay fixed inset-0 z-0" />

      <div className="relative z-10 mx-auto max-w-4xl space-y-6 sm:space-y-8">
        {/* Top Standalone Admin Status Bar */}
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            {isSupabaseConfigured ? (
              <span className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-brass-500/75 bg-mahogany-900/95 px-3.5 py-2 font-kufi text-xs font-semibold text-brass-200 shadow-inner">
                <span
                  aria-hidden="true"
                  className="h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.85)]"
                />
                <span>متصل بقاعدة البيانات المباشرة</span>
              </span>
            ) : (
              <span className="inline-flex min-h-[44px] items-center rounded-xl border border-amber-500/60 bg-mahogany-900 px-3.5 py-2 font-kufi text-xs font-semibold text-amber-200">
                وضع التجربة المحلي
              </span>
            )}

            <CairoClockBadge />
          </div>

          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-xl border border-brass-700/75 bg-mahogany-900 px-4 py-2 font-kufi text-xs font-semibold text-dial-cream hover:bg-mahogany-800 sm:text-sm"
          >
            <LogOut aria-hidden="true" className="h-4 w-4 text-brass-400" />
            <span>خروج</span>
          </button>
        </header>

        {/* Studio Header Plaque */}
        <div className="relative z-0 overflow-hidden rounded-[24px] border-2 border-brass-700/85 mahogany-cabinet px-4 py-6 shadow-cabinet sm:p-6">
          <BrassCornerProtector corner="top-right" />
          <BrassCornerProtector corner="top-left" />
          <BrassCornerProtector corner="bottom-right" />
          <BrassCornerProtector corner="bottom-left" />

          <div className="relative z-10 flex flex-col items-center justify-between gap-4 px-3 py-1 sm:flex-row sm:px-5">
            <div className="flex flex-col items-center gap-3 text-center sm:flex-row sm:gap-4 sm:text-right">
              <BrassCrestBadge
                logoUrl={radioState.logo_url}
                stationName={radioState.station_name}
                compact
              />
              <div className="min-w-0">
                <h1 className="font-calligraphy text-2xl font-bold text-dial-cream calligraphy-engraved sm:text-3xl">
                  غرفة إذاعة راديو المنجلية الأرثوذكسية
                </h1>
                <p className="mt-1 font-body text-sm leading-relaxed text-brass-200/90 sm:text-base">
                  إدارة جدول الصلوات الأسبوعي المتكرر وملفات أوقات الفراغ والبث المباشر الاستثنائي
                </p>
              </div>
            </div>

            <div className="shrink-0">
              <JewelOnAirLight
                isLive={radioState.is_live}
                isPoweredOn={radioState.is_live}
              />
            </div>
          </div>
        </div>

        {/* Feedback Banner */}
        {studioBanner && (
          <div
            role="status"
            aria-live="polite"
            className="rounded-xl border-2 border-brass-400 bg-mahogany-900 px-4 py-3 font-kufi text-sm font-semibold leading-relaxed text-dial-cream shadow-lg"
          >
            {studioBanner}
          </div>
        )}

        {/* ==================================================================== */}
        {/* القسم الأول: جدول الصلوات الأسبوعي المتكرر (السبت – الجمعة)           */}
        {/* ==================================================================== */}
        <section
          aria-label="القسم الأول: جدول الصلوات الأسبوعي المتكرر"
          className="relative z-0 overflow-hidden rounded-[24px] border-2 border-brass-700/85 mahogany-cabinet px-4 py-6 shadow-cabinet sm:p-6"
        >
          <BrassCornerProtector corner="top-right" />
          <BrassCornerProtector corner="top-left" />

          <div className="relative z-10 px-3 sm:px-4">
            <div className="mb-4 border-b border-brass-700/40 pb-3 text-right">
              <h2 className="font-calligraphy text-2xl font-bold leading-snug text-dial-cream">
                ١. جدول الصلوات الأسبوعي المتكرر (السبت – الجمعة)
              </h2>
              <p className="mt-1.5 font-body text-sm leading-relaxed text-brass-200/85 sm:text-base">
                نظّم جدول كل يوم من أيام الأسبوع مرة واحدة ويتكرر تلقائياً كل أسبوع بتوقيت مصر، مع التبديل التلقائي لجدول اليوم الجديد في منتصف الليل.
              </p>
            </div>

            <DailyScheduleManager
              weeklyItems={weeklySchedule}
              selectedDow={selectedDow}
              todayCairoDow={todayCairoDow}
              onSelectDow={setSelectedDow}
              previewingUrl={previewingUrl}
              onPreviewUrl={handlePreviewUrl}
              onCreateItem={handleCreateScheduleItem}
              onUpdateItem={handleUpdateScheduleItem}
              onTogglePinItem={handleTogglePinScheduleItem}
              onDeleteItem={handleDeleteScheduleItem}
              onCopyDaySchedule={handleCopyDaySchedule}
              onRebalanceDay={handleRebalanceDay}
              onBatchUploadComplete={handleBatchUploadComplete}
              onForceSyncToday={handleForceSyncToday}
              isSyncingToday={isSyncingToday}
            />
          </div>
        </section>

        {/* ==================================================================== */}
        {/* القسم الثاني: ملفات ما بين الصلوات — أوقات الفراغ                    */}
        {/* ==================================================================== */}
        <section
          aria-label="القسم الثاني: ملفات ما بين الصلوات — أوقات الفراغ"
          className="relative z-0 overflow-hidden rounded-[24px] border-2 border-brass-700/85 mahogany-cabinet px-4 py-6 shadow-cabinet sm:p-6"
        >
          <BrassCornerProtector corner="top-right" />
          <BrassCornerProtector corner="top-left" />

          <div className="relative z-10 px-3 sm:px-4">
            <div className="mb-4 border-b border-brass-700/40 pb-3 text-right">
              <h2 className="font-calligraphy text-2xl font-bold leading-snug text-dial-cream">
                ٢. ملفات ما بين الصلوات — أوقات الفراغ
              </h2>
              <p className="mt-1.5 font-body text-sm leading-relaxed text-brass-200/90 sm:text-base">
                الملفات الصوتية المضافة هنا (ترانيم، ألحان، عظات) تعمل تلقائياً وبشكل مستمر في الأوقات الفارغة ما بين مواعيد الصلوات اليومية، وتتوقف تلقائياً بمجرد حلول موعد الصلاة التالية.
              </p>
            </div>

            <FillerTracksManager
              tracks={fillerTracks}
              previewingUrl={previewingUrl}
              onPreviewUrl={handlePreviewUrl}
              onCreateTrack={handleCreateFillerTrack}
              onUpdateTrack={handleUpdateFillerTrack}
              onReorderTracks={handleReorderFillerTracks}
              onDeleteTrack={handleDeleteFillerTrack}
            />
          </div>
        </section>

        {/* ==================================================================== */}
        {/* القسم الثالث: البث المباشر الاستثنائي (خيار اختياري)                  */}
        {/* ==================================================================== */}
        <section
          aria-label="القسم الثالث: البث المباشر الاستثنائي"
          className="relative z-0 overflow-hidden rounded-[24px] border-2 border-brass-700/85 mahogany-cabinet px-4 py-6 shadow-cabinet sm:p-6"
        >
          <BrassCornerProtector corner="top-right" />
          <BrassCornerProtector corner="top-left" />

          <div className="relative z-10 space-y-5 px-3 sm:px-4">
            <div className="border-b border-brass-700/40 pb-3 text-right">
              <h2 className="font-calligraphy text-2xl font-bold leading-snug text-dial-cream">
                ٣. البث المباشر الاستثنائي (خيار اختياري)
              </h2>
              <p className="mt-1.5 font-body text-sm leading-relaxed text-brass-200/90 sm:text-base">
                اقفل الزرار ده في الأيام العادية عشان الراديو يمشي على جدول الصلوات، وافتحه بس وقت ما تحب تذيع قداس أو اجتماع لايف فيظهر فوراً في تطبيق الشعب.
              </p>
            </div>

            <LiveBroadcastPanel
              radioState={radioState}
              stopAudioSignal={stopLiveAudioSignal}
              onBeforeAudioTest={stopPreview}
              onRadioStateUpdated={handleRadioStateUpdated}
              onNotice={showNotice}
            />
          </div>
        </section>

        {/* Collapsible Church Broadcast Guide */}
        <section
          aria-label="دليل تشغيل البث من الكنيسة"
          className="relative z-0 overflow-hidden rounded-[24px] border-2 border-brass-700/85 mahogany-cabinet px-4 py-6 shadow-cabinet sm:p-6"
        >
          <BrassCornerProtector corner="top-right" />
          <BrassCornerProtector corner="top-left" />
          <BrassCornerProtector corner="bottom-right" />
          <BrassCornerProtector corner="bottom-left" />

          <div className="relative z-10 px-3 sm:px-4">
            <button
              type="button"
              aria-expanded={isGuideOpen}
              aria-controls="church-broadcast-guide-panel"
              onClick={() => setIsGuideOpen((prev) => !prev)}
              className="flex min-h-[52px] w-full cursor-pointer items-center justify-between gap-3 rounded-xl px-1 py-1 text-right transition-colors hover:text-dial-glow"
            >
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-brass-600/80 bg-mahogany-950/90 text-brass-300 shadow-inner">
                  <BookOpen aria-hidden="true" className="h-5 w-5" />
                </span>
                <div>
                  <h2 className="font-calligraphy text-xl font-bold text-dial-cream sm:text-2xl">
                    دليل تشغيل البث المباشر من الكنيسة
                  </h2>
                  <p className="mt-0.5 font-body text-xs text-brass-200/85 sm:text-sm">
                    ٣ خطوات بسيطة ومجانية بالكامل لنقل صوت الميكروفون من الكنيسة وقت القداس أو الاجتماع
                  </p>
                </div>
              </div>

              <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-brass-700/80 bg-mahogany-950/85 text-brass-300">
                {isGuideOpen ? (
                  <ChevronUp aria-hidden="true" className="h-5 w-5" />
                ) : (
                  <ChevronDown aria-hidden="true" className="h-5 w-5" />
                )}
              </span>
            </button>

            {isGuideOpen && (
              <div
                id="church-broadcast-guide-panel"
                className="mt-4 space-y-3 border-t border-brass-700/45 pt-4"
              >
                <ol className="space-y-3">
                  <li className="flex items-start gap-3 rounded-xl border border-brass-700/60 bg-mahogany-950/80 p-3.5">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-brass-500/80 brass-plate font-kufi text-sm font-bold text-mahogany-950">
                      ١
                    </span>
                    <p className="font-body text-sm leading-relaxed text-dial-cream sm:text-base">
                      إنشاء محطة إذاعية مجانية على خدمة البث الصوتي ونسخ رابط الاستماع المؤمّن ولصقه في خانة البث المباشر فوق مرة واحدة فقط وحفظه.
                    </p>
                  </li>

                  <li className="flex items-start gap-3 rounded-xl border border-brass-700/60 bg-mahogany-950/80 p-3.5">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-brass-500/80 brass-plate font-kufi text-sm font-bold text-mahogany-950">
                      ٢
                    </span>
                    <p className="font-body text-sm leading-relaxed text-dial-cream sm:text-base">
                      تشغيل البث من الهاتف أو الكمبيوتر عبر برنامج البث الإذاعي وربطه ببيانات المحطة، ثم الضغط على{' '}
                      <strong className="text-brass-200">
                        «اختبار صوت البث قبل الظهور للشعب»
                      </strong>{' '}
                      للتأكد أن الصوت واصل وصافي.
                    </p>
                  </li>

                  <li className="flex items-start gap-3 rounded-xl border border-brass-700/60 bg-mahogany-950/80 p-3.5">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-brass-500/80 brass-plate font-kufi text-sm font-bold text-mahogany-950">
                      ٣
                    </span>
                    <p className="font-body text-sm leading-relaxed text-dial-cream sm:text-base">
                      فتح مفتاح{' '}
                      <strong className="text-dial-glow">
                        «تفعيل وإظهار البث المباشر على الراديو»
                      </strong>{' '}
                      فوق، وعند انتهاء البث إغلاق المفتاح ليعود الراديو فوراً إلى جدول الصلوات اليومية.
                    </p>
                  </li>
                </ol>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
