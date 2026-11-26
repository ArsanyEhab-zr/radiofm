import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { SAIDI_COPY, STATION_CONFIG } from '@/config/station';
import {
  buildDailyTimeline,
  getActiveFillerTracks,
  getCairoTimeSnapshot,
  resolveBroadcastAtCairoSecond,
} from '@/lib/cairoSchedule';
import {
  registerMediaSessionHandlers,
  updateMediaSessionMetadata,
} from '@/lib/mediaSession';
import {
  isNativeRadioAvailable,
  NativeRadioPlayer,
  type NativePlaybackSnapshot,
  type NativePlaybackState,
} from '@/lib/nativeRadioPlayer';
import {
  buildReconnectStreamUrl,
  fetchListenerBundleStrict,
  fetchListenerCatalogStrict,
  fetchListenerLiveCheckStrict,
  readCachedListenerBundle,
  writeCachedListenerBundle,
  type ListenerLiveCheckSnapshot,
  type ListenerProgramBundle,
} from '@/lib/radioSync';
import { playMechanicalSwitchClick } from '@/lib/soundEffects';
import type {
  BroadcastMode,
  CairoTimeSnapshot,
  DailyScheduleItem,
  FillerTrack,
  PlayerConnectionStatus,
  RadioState,
  UpcomingPrayerInfo,
} from '@/types/radio';

interface UseRadioEngineReturn {
  radioState: RadioState;
  schedule: DailyScheduleItem[];
  fillerTracks: FillerTrack[];
  cairoTime: CairoTimeSnapshot;
  broadcastMode: BroadcastMode;
  nowPlayingTitle: string;
  activeScheduleItemId: string | null;
  nextPrayer: UpcomingPrayerInfo | null;
  isPoweredOn: boolean;
  volume: number;
  status: PlayerConnectionStatus;
  statusHeadline: string;
  audioLevel: number;
  togglePower: () => void;
  setPower: (on: boolean) => void;
  setVolume: (nextVolume: number) => void;
  retryPlayback: () => void;
}

const LIVE_POLL_BASE_MS = 60_000;
const LIVE_POLL_JITTER_MS = 15_000;
const CATALOG_POLL_BASE_MS = 300_000;
const CATALOG_POLL_JITTER_MS = 30_000;
const RESUME_SYNC_THROTTLE_MS = 45_000;
const BACKOFF_INITIAL_MS = 30_000;
const BACKOFF_MAX_MS = 300_000;
const BACKOFF_JITTER_MS = 5_000;

const withRandomJitter = (baseMs: number, maxJitterMs: number): number =>
  baseMs + (maxJitterMs > 0 ? Math.floor(Math.random() * maxJitterMs) : 0);

const computeBackoffDelayMs = (consecutiveFailures: number): number => {
  const exponent = Math.min(4, Math.max(0, consecutiveFailures - 1));
  const base = Math.min(BACKOFF_MAX_MS, BACKOFF_INITIAL_MS * 2 ** exponent);
  const maxJitter = Math.min(
    BACKOFF_JITTER_MS,
    Math.max(0, BACKOFF_MAX_MS - base)
  );
  return withRandomJitter(base, maxJitter);
};

const isRadioStateEqual = (a: RadioState, b: RadioState): boolean =>
  a.is_live === b.is_live &&
  a.live_title === b.live_title &&
  a.live_stream_url === b.live_stream_url &&
  a.station_name === b.station_name &&
  a.station_subtitle === b.station_subtitle &&
  a.logo_url === b.logo_url &&
  a.updated_at === b.updated_at;

const hasLiveCheckChanged = (
  current: RadioState,
  check: ListenerLiveCheckSnapshot
): boolean =>
  current.is_live !== check.is_live ||
  current.live_title !== check.live_title ||
  current.live_stream_url !== check.live_stream_url ||
  current.updated_at !== check.updated_at;

const isScheduleEqual = (
  a: DailyScheduleItem[],
  b: DailyScheduleItem[]
): boolean => {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    const itemA = a[i];
    const itemB = b[i];
    if (
      itemA.id !== itemB.id ||
      itemA.title !== itemB.title ||
      itemA.start_time !== itemB.start_time ||
      itemA.sequence_order !== itemB.sequence_order ||
      itemA.audio_url !== itemB.audio_url ||
      itemA.duration_seconds !== itemB.duration_seconds ||
      itemA.is_active !== itemB.is_active
    ) {
      return false;
    }
  }
  return true;
};

const isFillerTracksEqual = (a: FillerTrack[], b: FillerTrack[]): boolean => {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    const trackA = a[i];
    const trackB = b[i];
    if (
      trackA.id !== trackB.id ||
      trackA.title !== trackB.title ||
      trackA.audio_url !== trackB.audio_url ||
      trackA.duration_seconds !== trackB.duration_seconds ||
      trackA.sort_order !== trackB.sort_order ||
      trackA.is_active !== trackB.is_active
    ) {
      return false;
    }
  }
  return true;
};

const extractTrackKeyId = (trackKey: string, prefix: string): string | null => {
  if (!trackKey.startsWith(prefix)) return null;
  const rest = trackKey.slice(prefix.length);
  const colonIdx = rest.indexOf(':');
  const id = colonIdx > 0 ? rest.slice(0, colonIdx) : rest;
  return id || null;
};

const mapNativeStateToStatus = (
  nativeState: NativePlaybackState,
  mode: BroadcastMode
): PlayerConnectionStatus => {
  switch (nativeState) {
    case 'buffering':
      return 'tuning';
    case 'playing':
      return mode === 'live'
        ? 'playing_live'
        : mode === 'scheduled'
          ? 'playing_scheduled'
          : mode === 'filler'
            ? 'playing_filler'
            : 'playing_live';
    case 'error':
      return 'error';
    case 'paused':
    case 'stopped':
    case 'idle':
    default:
      return 'off';
  }
};

export const useRadioEngine = (): UseRadioEngineReturn => {
  const useNativeEngine = useMemo(() => isNativeRadioAvailable(), []);
  const initialBundleRef = useRef<ListenerProgramBundle | null>(null);
  if (initialBundleRef.current === null) {
    initialBundleRef.current = readCachedListenerBundle();
  }
  const initialBundle = initialBundleRef.current;

  const [radioState, setRadioState] = useState<RadioState>(
    initialBundle.radioState
  );
  const [schedule, setSchedule] = useState<DailyScheduleItem[]>(
    initialBundle.schedule
  );
  const [fillerTracks, setFillerTracks] = useState<FillerTrack[]>(
    initialBundle.fillerTracks
  );
  const [cairoTime, setCairoTime] = useState<CairoTimeSnapshot>(() =>
    getCairoTimeSnapshot()
  );

  const [isPoweredOn, setIsPoweredOn] = useState<boolean>(false);
  const [volume, setVolumeState] = useState<number>(0.8);
  const [status, setStatus] = useState<PlayerConnectionStatus>('off');
  const [audioLevel, setAudioLevel] = useState<number>(0);

  // Sticky filler track ID so a playing filler track is NEVER cut mid-song by 1s ticks or background polls
  const [stickyFillerId, setStickyFillerId] = useState<string | null>(null);
  // Early-finish schedule chaining override when an audio file ends before its nominal duration
  const [earlyChainItemId, setEarlyChainItemId] = useState<string | null>(null);
  const [reconnectNonce, setReconnectNonce] = useState<number>(0);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const pendingSeekRef = useRef<number | null>(null);
  const reconnectTimestampRef = useRef<number | null>(null);
  const liveWatchdogTimerRef = useRef<number | null>(null);
  const retryTimerRef = useRef<number | null>(null);
  const pollTimeoutRef = useRef<number | null>(null);
  const lastSuccessfulSyncMsRef = useRef<number>(0);
  const nextCatalogSyncAtMsRef = useRef<number>(0);
  const consecutiveFailuresRef = useRef<number>(0);
  const inFlightSyncRef = useRef<boolean>(false);
  const hasInitialServerSyncRef = useRef<boolean>(false);
  const hasWrittenInitialCacheRef = useRef<boolean>(false);
  const isAppForegroundRef = useRef<boolean>(
    typeof document === 'undefined'
      ? true
      : document.visibilityState === 'visible'
  );
  const updatePollingPowerStateRef = useRef<(() => void) | null>(null);

  const isPoweredOnRef = useRef<boolean>(false);
  const volumeRef = useRef<number>(0.8);
  const activeModeRef = useRef<BroadcastMode>('idle');
  const activeFillersRef = useRef<FillerTrack[]>([]);
  const stickyFillerIdRef = useRef<string | null>(null);
  const radioStateRef = useRef<RadioState>(initialBundle.radioState);
  const scheduleRef = useRef<DailyScheduleItem[]>(initialBundle.schedule);
  const fillerTracksRef = useRef<FillerTrack[]>(initialBundle.fillerTracks);
  const activeScheduleItemRef = useRef<DailyScheduleItem | null>(null);
  const resolvedActiveScheduleIdRef = useRef<string | null>(null);
  const nativeActiveKeyRef = useRef<string | null>(null);
  const lastNativeReconnectNonceRef = useRef<number>(0);
  const lastUiPowerOnMsRef = useRef<number>(0);

  isPoweredOnRef.current = isPoweredOn;
  volumeRef.current = volume;
  radioStateRef.current = radioState;
  scheduleRef.current = schedule;
  fillerTracksRef.current = fillerTracks;

  const activeFillers = useMemo(
    () => getActiveFillerTracks(fillerTracks),
    [fillerTracks]
  );
  activeFillersRef.current = activeFillers;

  // Resolve exact Cairo-time priority broadcast every second
  const resolved = useMemo(
    () =>
      resolveBroadcastAtCairoSecond({
        radioState,
        schedule,
        fillerTracks,
        secondsSinceMidnight: cairoTime.secondsSinceMidnight,
      }),
    [radioState, schedule, fillerTracks, cairoTime.secondsSinceMidnight]
  );

  // Clear early-chain override once Cairo time naturally catches up or leaves scheduled mode
  useEffect(() => {
    if (
      resolved.mode !== 'scheduled' ||
      (earlyChainItemId && resolved.activeScheduleItem?.id === earlyChainItemId)
    ) {
      setEarlyChainItemId(null);
    }
  }, [resolved.mode, resolved.activeScheduleItem?.id, earlyChainItemId]);

  // Keep sticky filler track stable during gap loops; clear when leaving filler mode
  useEffect(() => {
    if (resolved.mode !== 'filler') {
      if (stickyFillerId !== null) {
        setStickyFillerId(null);
      }
      return;
    }

    const stillExists =
      stickyFillerId !== null &&
      activeFillers.some((track) => track.id === stickyFillerId);

    if (!stillExists) {
      const initialTrack = resolved.activeFillerTrack ?? activeFillers[0] ?? null;
      if (initialTrack) {
        pendingSeekRef.current = resolved.offsetSeconds;
        setStickyFillerId(initialTrack.id);
      } else {
        setStickyFillerId(null);
      }
    }
  }, [
    resolved.mode,
    resolved.activeFillerTrack,
    resolved.offsetSeconds,
    activeFillers,
    stickyFillerId,
  ]);

  stickyFillerIdRef.current = stickyFillerId;

  // Determine exact effective item & primitive playback URL
  const effectiveScheduledItem = useMemo(() => {
    if (resolved.mode !== 'scheduled') return null;
    if (earlyChainItemId) {
      const found = schedule.find(
        (item) => item.id === earlyChainItemId && item.is_active
      );
      if (found) return found;
    }
    return resolved.activeScheduleItem;
  }, [resolved.mode, resolved.activeScheduleItem, earlyChainItemId, schedule]);

  activeScheduleItemRef.current = effectiveScheduledItem;

  const effectiveFillerTrack = useMemo(() => {
    if (resolved.mode !== 'filler') return null;
    if (stickyFillerId) {
      const matched = activeFillers.find((t) => t.id === stickyFillerId);
      if (matched) return matched;
    }
    return resolved.activeFillerTrack ?? activeFillers[0] ?? null;
  }, [resolved.mode, resolved.activeFillerTrack, activeFillers, stickyFillerId]);

  const effectiveMode: BroadcastMode = resolved.mode;
  activeModeRef.current = effectiveMode;
  resolvedActiveScheduleIdRef.current = resolved.activeScheduleItem?.id ?? null;

  const targetAudioKey = useMemo(() => {
    if (!isPoweredOn) return 'off';
    if (effectiveMode === 'live') return `live:${resolved.audioUrl}`;
    if (effectiveMode === 'scheduled' && effectiveScheduledItem) {
      return `scheduled:${effectiveScheduledItem.id}:${effectiveScheduledItem.audio_url}`;
    }
    if (effectiveMode === 'filler' && effectiveFillerTrack) {
      return `filler:${effectiveFillerTrack.id}:${effectiveFillerTrack.audio_url}`;
    }
    return 'idle';
  }, [
    isPoweredOn,
    effectiveMode,
    resolved.audioUrl,
    effectiveScheduledItem,
    effectiveFillerTrack,
  ]);

  const targetAudioUrl = useMemo(() => {
    if (!isPoweredOn) return '';
    if (effectiveMode === 'live') {
      return reconnectNonce > 0 && reconnectTimestampRef.current
        ? buildReconnectStreamUrl(
            resolved.audioUrl,
            reconnectTimestampRef.current
          )
        : resolved.audioUrl;
    }
    if (effectiveMode === 'scheduled') {
      return effectiveScheduledItem?.audio_url?.trim() ?? '';
    }
    if (effectiveMode === 'filler') {
      return effectiveFillerTrack?.audio_url?.trim() ?? '';
    }
    return '';
  }, [
    isPoweredOn,
    effectiveMode,
    resolved.audioUrl,
    effectiveScheduledItem?.audio_url,
    effectiveFillerTrack?.audio_url,
    reconnectNonce,
  ]);

  const nowPlayingTitle = useMemo(() => {
    if (effectiveMode === 'live') return resolved.title;
    if (effectiveMode === 'scheduled' && effectiveScheduledItem) {
      return effectiveScheduledItem.title;
    }
    if (effectiveMode === 'filler' && effectiveFillerTrack) {
      return effectiveFillerTrack.title;
    }
    return SAIDI_COPY.waitingForNextPrayer;
  }, [
    effectiveMode,
    resolved.title,
    effectiveScheduledItem,
    effectiveFillerTrack,
  ]);

  // Capture initial seek offset whenever switching into a scheduled item
  const prevTargetKeyRef = useRef<string>('off');
  if (prevTargetKeyRef.current !== targetAudioKey) {
    if (effectiveMode === 'scheduled') {
      const isEarlyChained =
        Boolean(earlyChainItemId) &&
        effectiveScheduledItem?.id === earlyChainItemId;
      pendingSeekRef.current = isEarlyChained ? 0 : resolved.offsetSeconds;
    } else if (effectiveMode === 'live') {
      pendingSeekRef.current = null;
    }
    prevTargetKeyRef.current = targetAudioKey;
  }

  const clearRecoveryTimers = useCallback(() => {
    if (liveWatchdogTimerRef.current !== null) {
      window.clearTimeout(liveWatchdogTimerRef.current);
      liveWatchdogTimerRef.current = null;
    }
    if (retryTimerRef.current !== null) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
  }, []);

  // 1-second Egypt Time (Africa/Cairo) ticker
  useEffect(() => {
    const id = window.setInterval(() => {
      setCairoTime(getCairoTimeSnapshot());
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  // Apply fetched listener data strictly when values actually changed (zero UI flicker / zero redundant bridge syncs)
  const applyProgramPatch = useCallback(
    (patch: Partial<ListenerProgramBundle>) => {
      let didChange = false;

      if (
        patch.radioState &&
        !isRadioStateEqual(radioStateRef.current, patch.radioState)
      ) {
        radioStateRef.current = patch.radioState;
        setRadioState(patch.radioState);
        didChange = true;
      }

      if (
        patch.schedule &&
        !isScheduleEqual(scheduleRef.current, patch.schedule)
      ) {
        scheduleRef.current = patch.schedule;
        setSchedule(patch.schedule);
        didChange = true;
      }

      if (
        patch.fillerTracks &&
        !isFillerTracksEqual(fillerTracksRef.current, patch.fillerTracks)
      ) {
        fillerTracksRef.current = patch.fillerTracks;
        setFillerTracks(patch.fillerTracks);
        didChange = true;
      }

      if (didChange || !hasWrittenInitialCacheRef.current) {
        hasWrittenInitialCacheRef.current = true;
        writeCachedListenerBundle({
          radioState: radioStateRef.current,
          schedule: scheduleRef.current,
          fillerTracks: fillerTracksRef.current,
        });
      }
    },
    []
  );

  const syncFromNativeSnapshot = useCallback(
    (snapshot: NativePlaybackSnapshot) => {
      if (snapshot.state === 'playing' || snapshot.state === 'buffering') {
        nativeActiveKeyRef.current = snapshot.trackKey || snapshot.url || null;

        const schedId = extractTrackKeyId(snapshot.trackKey || '', 'scheduled:');
        if (schedId && resolvedActiveScheduleIdRef.current !== schedId) {
          setEarlyChainItemId(schedId);
        }

        const fillerId = extractTrackKeyId(snapshot.trackKey || '', 'filler:');
        if (fillerId && stickyFillerIdRef.current !== fillerId) {
          setStickyFillerId(fillerId);
        }

        isPoweredOnRef.current = true;
        setIsPoweredOn(true);

        const modeForStatus: BroadcastMode =
          snapshot.mode === 'live' ||
          snapshot.mode === 'scheduled' ||
          snapshot.mode === 'filler'
            ? snapshot.mode
            : activeModeRef.current;

        setStatus(mapNativeStateToStatus(snapshot.state, modeForStatus));
        return;
      }

      if (snapshot.state === 'error') {
        nativeActiveKeyRef.current = null;
        if (isPoweredOnRef.current) {
          setStatus('error');
        }
        return;
      }

      if (
        (snapshot.state === 'stopped' || snapshot.state === 'idle') &&
        Date.now() - lastUiPowerOnMsRef.current < 800
      ) {
        return;
      }

      nativeActiveKeyRef.current = null;
      clearRecoveryTimers();
      isPoweredOnRef.current = false;
      setIsPoweredOn(false);
      setStatus('off');
    },
    [clearRecoveryTimers]
  );

  // Sync station schedule & filler catalog to native background service (only fires on actual data changes)
  useEffect(() => {
    if (!useNativeEngine) return;
    void NativeRadioPlayer.syncProgramData({
      radioState,
      schedule,
      fillerTracks,
    }).catch(() => {});
  }, [useNativeEngine, radioState, schedule, fillerTracks]);

  // Pause or resume polling timers whenever playback state toggles while hidden (Background Idle Saver)
  useEffect(() => {
    updatePollingPowerStateRef.current?.();
  }, [isPoweredOn]);

  // High-Scale Listener Tiered Polling Engine (0 Realtime WebSockets -> scales to 5,000–10,000+ Free Tier listeners):
  //   - Initial Load: full bundle fetch once + localStorage cache hydration
  //   - Fast Live-Check Tier: minimal radio_state row every 60s + 0–15s jitter
  //   - Schedule & Fillers Tier: active catalog every 5m + 0–30s jitter (or immediately if radio_state changes)
  //   - Foreground Resume: throttled to >= 45s since last successful sync
  //   - Background Idle Saver: pauses timers when hidden AND stopped/paused
  //   - Exponential Backoff: 30s -> 60s -> 120s -> 240s -> 5m max on network errors, instant reset on 'online'
  useEffect(() => {
    let isMounted = true;

    const clearPollTimer = () => {
      if (pollTimeoutRef.current !== null) {
        window.clearTimeout(pollTimeoutRef.current);
        pollTimeoutRef.current = null;
      }
    };

    const shouldPausePolling = (): boolean =>
      !isAppForegroundRef.current && !isPoweredOnRef.current;

    const reconcileNativeState = () => {
      if (!useNativeEngine) return;
      void NativeRadioPlayer.getState()
        .then(syncFromNativeSnapshot)
        .catch(() => {});
    };

    const scheduleNextPoll = () => {
      clearPollTimer();
      if (!isMounted || shouldPausePolling()) {
        return;
      }

      const delayMs =
        consecutiveFailuresRef.current > 0
          ? computeBackoffDelayMs(consecutiveFailuresRef.current)
          : withRandomJitter(LIVE_POLL_BASE_MS, LIVE_POLL_JITTER_MS);

      pollTimeoutRef.current = window.setTimeout(() => {
        pollTimeoutRef.current = null;
        void runSync(hasInitialServerSyncRef.current ? 'tiered' : 'full');
      }, delayMs);
    };

    const runSync = async (mode: 'full' | 'tiered') => {
      if (!isMounted || inFlightSyncRef.current) return;
      if (shouldPausePolling()) {
        clearPollTimer();
        return;
      }

      clearPollTimer();

      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        consecutiveFailuresRef.current += 1;
        scheduleNextPoll();
        return;
      }

      inFlightSyncRef.current = true;
      try {
        if (mode === 'full') {
          const bundle = await fetchListenerBundleStrict();
          if (!isMounted) return;
          applyProgramPatch(bundle);
          hasInitialServerSyncRef.current = true;
          nextCatalogSyncAtMsRef.current =
            Date.now() +
            withRandomJitter(CATALOG_POLL_BASE_MS, CATALOG_POLL_JITTER_MS);
        } else {
          const liveCheck = await fetchListenerLiveCheckStrict();
          if (!isMounted) return;

          const liveChanged = hasLiveCheckChanged(
            radioStateRef.current,
            liveCheck
          );
          const catalogDue = Date.now() >= nextCatalogSyncAtMsRef.current;

          if (liveChanged) {
            // Apply live toggle immediately for zero-latency switchover, then refresh full program bundle
            applyProgramPatch({
              radioState: {
                ...radioStateRef.current,
                is_live: liveCheck.is_live,
                live_title: liveCheck.live_title,
                live_stream_url: liveCheck.live_stream_url,
                updated_at: liveCheck.updated_at,
              },
            });
            const fullBundle = await fetchListenerBundleStrict();
            if (!isMounted) return;
            applyProgramPatch(fullBundle);
            nextCatalogSyncAtMsRef.current =
              Date.now() +
              withRandomJitter(CATALOG_POLL_BASE_MS, CATALOG_POLL_JITTER_MS);
          } else if (catalogDue) {
            const catalog = await fetchListenerCatalogStrict();
            if (!isMounted) return;
            applyProgramPatch(catalog);
            nextCatalogSyncAtMsRef.current =
              Date.now() +
              withRandomJitter(CATALOG_POLL_BASE_MS, CATALOG_POLL_JITTER_MS);
          }
        }

        consecutiveFailuresRef.current = 0;
        lastSuccessfulSyncMsRef.current = Date.now();
      } catch {
        // Retain cached/current state cleanly and back off exponentially
        consecutiveFailuresRef.current += 1;
      } finally {
        inFlightSyncRef.current = false;
        if (isMounted) {
          scheduleNextPoll();
        }
      }
    };

    updatePollingPowerStateRef.current = () => {
      if (!isMounted) return;
      if (shouldPausePolling()) {
        clearPollTimer();
      } else if (pollTimeoutRef.current === null && !inFlightSyncRef.current) {
        scheduleNextPoll();
      }
    };

    const handleForegroundResume = () => {
      isAppForegroundRef.current = true;
      setCairoTime(getCairoTimeSnapshot());
      reconcileNativeState();

      const elapsedSinceSync = Date.now() - lastSuccessfulSyncMsRef.current;
      if (
        !hasInitialServerSyncRef.current ||
        elapsedSinceSync >= RESUME_SYNC_THROTTLE_MS
      ) {
        void runSync(hasInitialServerSyncRef.current ? 'tiered' : 'full');
      } else if (pollTimeoutRef.current === null && !inFlightSyncRef.current) {
        scheduleNextPoll();
      }
    };

    const handleBackground = () => {
      isAppForegroundRef.current = false;
      if (shouldPausePolling()) {
        clearPollTimer();
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        handleForegroundResume();
      } else {
        handleBackground();
      }
    };

    const handleOnline = () => {
      consecutiveFailuresRef.current = 0;
      if (!shouldPausePolling() && !inFlightSyncRef.current) {
        void runSync(hasInitialServerSyncRef.current ? 'tiered' : 'full');
      }
    };

    reconcileNativeState();
    void runSync('full');

    window.addEventListener('focus', handleForegroundResume);
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('online', handleOnline);

    const appStateHandle = useNativeEngine
      ? CapacitorApp.addListener('appStateChange', ({ isActive }) => {
          if (isActive) {
            handleForegroundResume();
          } else {
            handleBackground();
          }
        })
      : null;

    return () => {
      isMounted = false;
      updatePollingPowerStateRef.current = null;
      clearPollTimer();
      window.removeEventListener('focus', handleForegroundResume);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('online', handleOnline);
      if (appStateHandle) {
        void appStateHandle.then((handle) => handle.remove()).catch(() => {});
      }
    };
  }, [applyProgramPatch, syncFromNativeSnapshot, useNativeEngine]);

  // Initialize HTML5 Audio Element once on Web/PWA (Android native uses RadioAudioService ExoPlayer)
  useEffect(() => {
    if (useNativeEngine) return;
    const audio = new Audio();
    audio.preload = 'auto';
    audio.volume = volumeRef.current;
    audioRef.current = audio;
    (
      window as unknown as { __churchRadioAudio?: HTMLAudioElement }
    ).__churchRadioAudio = audio;

    return () => {
      clearRecoveryTimers();
      audio.pause();
      audio.removeAttribute('src');
      delete (window as unknown as { __churchRadioAudio?: HTMLAudioElement })
        .__churchRadioAudio;
    };
  }, [clearRecoveryTimers, useNativeEngine]);

  const advanceFillerLoop = useCallback(() => {
    const pool = activeFillersRef.current;
    if (pool.length === 0) {
      setStatus('empty');
      return;
    }

    const currentId = stickyFillerIdRef.current;
    const currentIdx = pool.findIndex((t) => t.id === currentId);
    const nextIdx = currentIdx === -1 ? 0 : (currentIdx + 1) % pool.length;
    const nextTrack = pool[nextIdx];

    pendingSeekRef.current = 0;

    if (nextTrack.id === currentId) {
      // Single filler track: loop cleanly from 0
      if (useNativeEngine) {
        if (isPoweredOnRef.current) {
          nativeActiveKeyRef.current = null;
          setReconnectNonce((n) => n + 1);
        }
        return;
      }
      const audio = audioRef.current;
      if (audio && isPoweredOnRef.current) {
        try {
          audio.currentTime = 0;
        } catch {
          // Ignore seek errors
        }
        void audio.play().catch(() => {
          // Handled by audio error listener
        });
      }
      return;
    }

    setStickyFillerId(nextTrack.id);
  }, [useNativeEngine]);

  const advanceScheduledChain = useCallback(() => {
    const currentItem = activeScheduleItemRef.current;
    if (!currentItem) return;

    const timeline = buildDailyTimeline(scheduleRef.current);
    const currentIdx = timeline.findIndex(
      (win) => win.item.id === currentItem.id
    );
    const nextWindow =
      currentIdx !== -1 && currentIdx + 1 < timeline.length
        ? timeline[currentIdx + 1]
        : null;

    // If next item belongs to the exact same start_time chain (e.g. 00:00 seq 1->2->3->4 or 17:00 seq 1->2), chain right away
    if (nextWindow && nextWindow.groupStartTime === currentItem.start_time) {
      pendingSeekRef.current = 0;
      setEarlyChainItemId(nextWindow.item.id);
      return;
    }

    // Otherwise check latest Cairo time cleanly (will drop into filler if window ended)
    setCairoTime(getCairoTimeSnapshot());
  }, []);

  const triggerLiveReconnect = useCallback(() => {
    if (!isPoweredOnRef.current || activeModeRef.current !== 'live') return;
    reconnectTimestampRef.current = Date.now();
    setStatus('tuning');
    setReconnectNonce((n) => n + 1);
  }, []);

  // CORE AUDIO EFFECT: strictly primitive dependencies only so 1s clock ticks never interrupt playback!
  useEffect(() => {
    if (useNativeEngine) {
      clearRecoveryTimers();

      if (!isPoweredOn) {
        nativeActiveKeyRef.current = null;
        setStatus('off');
        return;
      }

      if (!targetAudioUrl) {
        nativeActiveKeyRef.current = null;
        setStatus('empty');
        void NativeRadioPlayer.stop().catch(() => {});
        return;
      }

      if (
        nativeActiveKeyRef.current === targetAudioKey &&
        lastNativeReconnectNonceRef.current === reconnectNonce
      ) {
        pendingSeekRef.current = null;
        return;
      }

      const desiredSeek =
        effectiveMode === 'live' ? 0 : (pendingSeekRef.current ?? 0);
      pendingSeekRef.current = null;
      nativeActiveKeyRef.current = targetAudioKey;
      const forceReload = lastNativeReconnectNonceRef.current !== reconnectNonce;
      lastNativeReconnectNonceRef.current = reconnectNonce;

      const nativeSubtext =
        effectiveMode === 'filler'
          ? 'ألحان وتسابيح كنسية (بث متواصل)'
          : effectiveMode === 'scheduled'
            ? nowPlayingTitle
            : nowPlayingTitle || 'بث مباشر';

      setStatus('tuning');
      void NativeRadioPlayer.play({
        url: targetAudioUrl,
        title: nowPlayingTitle,
        subtext: nativeSubtext,
        mode: effectiveMode,
        trackKey: targetAudioKey,
        seekSeconds: Math.max(0, desiredSeek),
        volume: volumeRef.current,
        isLive: effectiveMode === 'live',
        forceReload,
      }).catch(() => {
        if (isPoweredOnRef.current) {
          setStatus('error');
        }
      });
      return;
    }

    const audio = audioRef.current;
    if (!audio) return;

    clearRecoveryTimers();

    if (!isPoweredOn) {
      audio.pause();
      audio.removeAttribute('src');
      setStatus('off');
      return;
    }

    if (!targetAudioUrl) {
      audio.pause();
      audio.removeAttribute('src');
      setStatus('empty');
      return;
    }

    const desiredSeek =
      effectiveMode === 'live' ? null : pendingSeekRef.current;

    setStatus('tuning');
    audio.removeAttribute('crossorigin');
    audio.preload = 'auto';
    audio.volume = volumeRef.current;
    audio.src = targetAudioUrl;

    let appliedSeek = false;
    const applySeek = () => {
      if (appliedSeek || desiredSeek === null) return;
      if (desiredSeek > 0.5) {
        if (!Number.isFinite(audio.duration) || audio.duration <= 3) return;
        const safeOffset =
          desiredSeek < audio.duration - 1.5
            ? desiredSeek
            : desiredSeek % Math.max(1, Math.floor(audio.duration - 1));
        try {
          audio.currentTime = Math.max(0, safeOffset);
        } catch {
          // Ignore non-seekable streams
        }
      }
      appliedSeek = true;
      pendingSeekRef.current = null;
    };

    if (desiredSeek !== null) {
      audio.addEventListener('loadedmetadata', applySeek);
      audio.addEventListener('canplay', applySeek);
      if (audio.readyState >= 1) {
        applySeek();
      }
    } else {
      pendingSeekRef.current = null;
    }

    if (effectiveMode === 'live') {
      liveWatchdogTimerRef.current = window.setTimeout(() => {
        triggerLiveReconnect();
      }, 6500);
    }

    void audio.play().catch((err: unknown) => {
      if (
        !isPoweredOnRef.current ||
        (err instanceof DOMException && err.name === 'AbortError')
      ) {
        return;
      }

      if (activeModeRef.current === 'live') {
        retryTimerRef.current = window.setTimeout(() => {
          triggerLiveReconnect();
        }, 1500);
      } else if (activeModeRef.current === 'filler') {
        retryTimerRef.current = window.setTimeout(() => {
          if (isPoweredOnRef.current && activeModeRef.current === 'filler') {
            advanceFillerLoop();
          }
        }, 1200);
      } else {
        setStatus('error');
      }
    });

    return () => {
      audio.removeEventListener('loadedmetadata', applySeek);
      audio.removeEventListener('canplay', applySeek);
    };
  }, [
    isPoweredOn,
    effectiveMode,
    targetAudioKey,
    targetAudioUrl,
    nowPlayingTitle,
    reconnectNonce,
    useNativeEngine,
    clearRecoveryTimers,
    advanceFillerLoop,
    triggerLiveReconnect,
  ]);

  // Native Android Foreground Service Event Listeners
  useEffect(() => {
    if (!useNativeEngine) return;

    const stateHandle = NativeRadioPlayer.addListener(
      'playbackState',
      (snapshot) => {
        syncFromNativeSnapshot(snapshot);
      }
    );

    const endedHandle = NativeRadioPlayer.addListener(
      'trackEnded',
      (event) => {
        if (!isPoweredOnRef.current) return;
        setCairoTime(getCairoTimeSnapshot());
        if (event.mode === 'live') {
          triggerLiveReconnect();
        } else if (event.mode === 'scheduled') {
          advanceScheduledChain();
        } else if (event.mode === 'filler') {
          advanceFillerLoop();
        }
      }
    );

    return () => {
      void stateHandle.then((h) => h.remove()).catch(() => {});
      void endedHandle.then((h) => h.remove()).catch(() => {});
    };
  }, [
    useNativeEngine,
    syncFromNativeSnapshot,
    triggerLiveReconnect,
    advanceScheduledChain,
    advanceFillerLoop,
  ]);

  // Persistent HTML5 Audio Event Listeners (Web/PWA only)
  useEffect(() => {
    if (useNativeEngine) return;
    const audio = audioRef.current;
    if (!audio) return;

    const handlePlaying = () => {
      if (!isPoweredOnRef.current || !audio.getAttribute('src')) return;
      clearRecoveryTimers();
      const mode = activeModeRef.current;
      setStatus(
        mode === 'live'
          ? 'playing_live'
          : mode === 'scheduled'
            ? 'playing_scheduled'
            : 'playing_filler'
      );
    };

    const handleTimeUpdate = () => {
      if (!isPoweredOnRef.current) return;
      if (
        activeModeRef.current === 'live' &&
        liveWatchdogTimerRef.current !== null
      ) {
        window.clearTimeout(liveWatchdogTimerRef.current);
        liveWatchdogTimerRef.current = null;
      }
    };

    const handleStall = () => {
      if (!isPoweredOnRef.current || !audio.getAttribute('src')) return;
      setStatus('tuning');
      if (
        activeModeRef.current === 'live' &&
        liveWatchdogTimerRef.current === null
      ) {
        liveWatchdogTimerRef.current = window.setTimeout(() => {
          triggerLiveReconnect();
        }, 6500);
      }
    };

    const handleEnded = () => {
      if (!isPoweredOnRef.current || !audio.getAttribute('src')) return;
      const mode = activeModeRef.current;
      if (mode === 'live') {
        retryTimerRef.current = window.setTimeout(() => {
          triggerLiveReconnect();
        }, 1000);
      } else if (mode === 'scheduled') {
        advanceScheduledChain();
      } else if (mode === 'filler') {
        advanceFillerLoop();
      }
    };

    const handleError = () => {
      if (!isPoweredOnRef.current || !audio.getAttribute('src')) return;
      clearRecoveryTimers();
      const mode = activeModeRef.current;

      if (mode === 'live') {
        setStatus('tuning');
        retryTimerRef.current = window.setTimeout(() => {
          triggerLiveReconnect();
        }, 1500);
      } else if (mode === 'filler') {
        setStatus('tuning');
        retryTimerRef.current = window.setTimeout(() => {
          if (isPoweredOnRef.current && activeModeRef.current === 'filler') {
            advanceFillerLoop();
          }
        }, 1200);
      } else {
        setStatus('error');
      }
    };

    audio.addEventListener('playing', handlePlaying);
    audio.addEventListener('timeupdate', handleTimeUpdate);
    audio.addEventListener('waiting', handleStall);
    audio.addEventListener('stalled', handleStall);
    audio.addEventListener('ended', handleEnded);
    audio.addEventListener('error', handleError);

    return () => {
      audio.removeEventListener('playing', handlePlaying);
      audio.removeEventListener('timeupdate', handleTimeUpdate);
      audio.removeEventListener('waiting', handleStall);
      audio.removeEventListener('stalled', handleStall);
      audio.removeEventListener('ended', handleEnded);
      audio.removeEventListener('error', handleError);
    };
  }, [
    advanceFillerLoop,
    advanceScheduledChain,
    clearRecoveryTimers,
    triggerLiveReconnect,
    useNativeEngine,
  ]);

  // Subtle acoustic speaker resonance animation while audio plays
  useEffect(() => {
    const isPlayingNow =
      isPoweredOn &&
      (status === 'playing_live' ||
        status === 'playing_scheduled' ||
        status === 'playing_filler');

    if (!isPlayingNow) {
      setAudioLevel(0);
      return;
    }

    let rafId = 0;
    const tick = (time: number) => {
      const waveA = Math.sin(time * 0.0045) * 0.22;
      const waveB = Math.sin(time * 0.011) * 0.14;
      const level = Math.max(
        0.15,
        Math.min(0.88, (0.48 + waveA + waveB) * volumeRef.current)
      );
      setAudioLevel(level);
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [isPoweredOn, status]);

  const setPower = useCallback(
    (on: boolean) => {
      playMechanicalSwitchClick(volumeRef.current);
      if (!on) {
        lastUiPowerOnMsRef.current = 0;
        nativeActiveKeyRef.current = null;
        clearRecoveryTimers();
        setIsPoweredOn(false);
        isPoweredOnRef.current = false;
        if (useNativeEngine) {
          void NativeRadioPlayer.stop().catch(() => {});
        }
        return;
      }

      // Refresh exact Cairo time & schedule offset when pressing Play
      lastUiPowerOnMsRef.current = Date.now();
      const freshTime = getCairoTimeSnapshot();
      setCairoTime(freshTime);
      reconnectTimestampRef.current = null;
      setIsPoweredOn(true);
      isPoweredOnRef.current = true;
    },
    [clearRecoveryTimers, useNativeEngine]
  );

  const togglePower = useCallback(() => {
    setPower(!isPoweredOnRef.current);
  }, [setPower]);

  const setVolume = useCallback(
    (nextVolume: number) => {
      const clamped = Math.max(0, Math.min(1, Number(nextVolume.toFixed(2))));
      setVolumeState(clamped);
      volumeRef.current = clamped;
      if (useNativeEngine) {
        void NativeRadioPlayer.setVolume({ volume: clamped }).catch(() => {});
        return;
      }
      if (audioRef.current) {
        audioRef.current.volume = clamped;
      }
    },
    [useNativeEngine]
  );

  const retryPlayback = useCallback(() => {
    if (!isPoweredOnRef.current) {
      setPower(true);
      return;
    }
    nativeActiveKeyRef.current = null;
    const freshTime = getCairoTimeSnapshot();
    setCairoTime(freshTime);
    if (activeModeRef.current === 'live') {
      triggerLiveReconnect();
    } else {
      if (activeModeRef.current === 'scheduled') {
        const freshResolved = resolveBroadcastAtCairoSecond({
          radioState,
          schedule: scheduleRef.current,
          fillerTracks,
          secondsSinceMidnight: freshTime.secondsSinceMidnight,
        });
        pendingSeekRef.current = freshResolved.offsetSeconds;
      }
      reconnectTimestampRef.current = Date.now();
      setReconnectNonce((n) => n + 1);
    }
  }, [fillerTracks, radioState, setPower, triggerLiveReconnect]);

  const statusHeadline = useMemo(() => {
    if (!isPoweredOn || status === 'off') {
      if (effectiveMode === 'idle') {
        return SAIDI_COPY.emptyGapPlayNotice;
      }
      return SAIDI_COPY.powerOffState;
    }
    if (status === 'tuning') {
      return SAIDI_COPY.tuningState;
    }
    if (status === 'error') {
      return SAIDI_COPY.streamError;
    }
    if (effectiveMode === 'live') {
      return SAIDI_COPY.liveBroadcastActive;
    }
    if (status === 'empty' || effectiveMode === 'idle') {
      return SAIDI_COPY.emptyGapPlayNotice;
    }
    if (effectiveMode === 'scheduled') {
      return SAIDI_COPY.scheduledPrayerSubline;
    }
    return SAIDI_COPY.fillerLoopSubline;
  }, [isPoweredOn, status, effectiveMode]);

  // MediaSession API / Native Notification metadata synchronization
  useEffect(() => {
    if (useNativeEngine) {
      if (isPoweredOn && targetAudioUrl) {
        const nativeSubtext =
          effectiveMode === 'filler'
            ? 'ألحان وتسابيح كنسية (بث متواصل)'
            : effectiveMode === 'scheduled'
              ? nowPlayingTitle
              : nowPlayingTitle || 'بث مباشر';
        void NativeRadioPlayer.updateMetadata({
          title: nowPlayingTitle,
          subtext: nativeSubtext,
          mode: effectiveMode,
          isLive: effectiveMode === 'live',
        }).catch(() => {});
      }
      return;
    }

    const isPlayingNow =
      isPoweredOn &&
      (status === 'playing_live' ||
        status === 'playing_scheduled' ||
        status === 'playing_filler');

    const stationLabel =
      radioState.station_name?.trim() || STATION_CONFIG.stationName;
    const artist =
      effectiveMode === 'live'
        ? `${stationLabel} - بث مباشر الآن`
        : effectiveMode === 'scheduled'
          ? `${stationLabel} - جدول الصلوات اليومية`
          : radioState.station_subtitle?.trim() || stationLabel;

    updateMediaSessionMetadata({
      title: nowPlayingTitle,
      artist,
      album: stationLabel,
      artworkUrl: radioState.logo_url,
      isPlaying: isPlayingNow,
    });
  }, [
    effectiveMode,
    isPoweredOn,
    nowPlayingTitle,
    radioState.logo_url,
    radioState.station_name,
    radioState.station_subtitle,
    status,
    targetAudioUrl,
    useNativeEngine,
  ]);

  useEffect(() => {
    if (useNativeEngine) return;
    return registerMediaSessionHandlers({
      onPlay: () => setPower(true),
      onPause: () => setPower(false),
      onStop: () => setPower(false),
    });
  }, [setPower, useNativeEngine]);

  return {
    radioState,
    schedule,
    fillerTracks,
    cairoTime,
    broadcastMode: effectiveMode,
    nowPlayingTitle,
    activeScheduleItemId:
      effectiveMode === 'scheduled' ? (effectiveScheduledItem?.id ?? null) : null,
    nextPrayer: resolved.nextPrayer,
    isPoweredOn,
    volume,
    status,
    statusHeadline,
    audioLevel,
    togglePower,
    setPower,
    setVolume,
    retryPlayback,
  };
};
