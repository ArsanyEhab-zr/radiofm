import {
  SEED_DAILY_SCHEDULE,
  SEED_RADIO_STATE,
} from '@/config/station';
import { sortDailyScheduleItems } from '@/lib/cairoSchedule';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import type {
  DailyScheduleItem,
  FillerTrack,
  RadioState,
} from '@/types/radio';

const LOCAL_STATE_KEY = 'church_radio_state_v3';
const LOCAL_SCHEDULE_KEY = 'church_radio_schedule_v2';
const LOCAL_FILLERS_KEY = 'church_radio_fillers_v3';
const LISTENER_CACHE_KEY = 'al_mangalia_listener_bundle_v1';

export interface ListenerProgramBundle {
  radioState: RadioState;
  schedule: DailyScheduleItem[];
  fillerTracks: FillerTrack[];
}

export interface ListenerLiveCheckSnapshot {
  is_live: boolean;
  live_title: string;
  live_stream_url: string;
  updated_at: string;
}

const safeReadLocal = <T>(key: string, fallback: T): T => {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
};

const safeWriteLocal = <T>(key: string, value: T): void => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors in restricted environments
  }
};

const sortFillerTracks = (tracks: FillerTrack[]): FillerTrack[] =>
  [...tracks].sort((a, b) => {
    const orderDiff = a.sort_order - b.sort_order;
    if (orderDiff !== 0) return orderDiff;
    return (a.created_at ?? a.id).localeCompare(b.created_at ?? b.id);
  });

const normalizeRadioState = (
  raw?: (Partial<RadioState> & { current_title?: string }) | null
): RadioState => {
  const merged = {
    ...SEED_RADIO_STATE,
    ...(raw ?? {}),
  };
  const resolvedLiveTitle =
    (typeof raw?.live_title === 'string' && raw.live_title.trim()) ||
    (typeof raw?.current_title === 'string' && raw.current_title.trim()) ||
    SEED_RADIO_STATE.live_title;

  const rawLogo = (merged.logo_url || '').trim();
  const resolvedLogoUrl =
    rawLogo.startsWith('https://') || rawLogo === SEED_RADIO_STATE.logo_url
      ? rawLogo
      : SEED_RADIO_STATE.logo_url;

  return {
    id: 1,
    is_live: Boolean(merged.is_live),
    live_title: resolvedLiveTitle,
    live_stream_url: merged.live_stream_url ?? '',
    station_name: merged.station_name || SEED_RADIO_STATE.station_name,
    station_subtitle:
      merged.station_subtitle || SEED_RADIO_STATE.station_subtitle,
    logo_url: resolvedLogoUrl,
    updated_at: merged.updated_at || new Date().toISOString(),
  };
};

export const verifyChurchAdmin = async (userId: string): Promise<boolean> => {
  if (!isSupabaseConfigured || !supabase) {
    return true;
  }
  const { data, error } = await supabase
    .from('admin_users')
    .select('user_id')
    .eq('user_id', userId)
    .maybeSingle();

  if (error || !data) {
    return false;
  }
  return data.user_id === userId;
};

export const fetchRadioState = async (): Promise<RadioState> => {
  if (!isSupabaseConfigured || !supabase) {
    return normalizeRadioState(
      safeReadLocal<RadioState>(LOCAL_STATE_KEY, SEED_RADIO_STATE)
    );
  }

  const { data, error } = await supabase
    .from('radio_state')
    .select(
      'id, is_live, live_title, live_stream_url, station_name, station_subtitle, logo_url, updated_at'
    )
    .eq('id', 1)
    .maybeSingle();

  if (error || !data) {
    return normalizeRadioState(
      safeReadLocal<RadioState>(LOCAL_STATE_KEY, SEED_RADIO_STATE)
    );
  }

  return normalizeRadioState(data as Partial<RadioState>);
};

export const fetchDailySchedule = async (): Promise<DailyScheduleItem[]> => {
  if (!isSupabaseConfigured || !supabase) {
    return sortDailyScheduleItems(
      safeReadLocal<DailyScheduleItem[]>(LOCAL_SCHEDULE_KEY, SEED_DAILY_SCHEDULE)
    );
  }

  const { data, error } = await supabase
    .from('daily_schedule')
    .select(
      'id, title, start_time, sequence_order, audio_url, github_asset_id, duration_seconds, is_active, created_at'
    )
    .order('start_time', { ascending: true })
    .order('sequence_order', { ascending: true })
    .order('created_at', { ascending: true });

  if (error || !data) {
    return sortDailyScheduleItems(
      safeReadLocal<DailyScheduleItem[]>(LOCAL_SCHEDULE_KEY, SEED_DAILY_SCHEDULE)
    );
  }

  return sortDailyScheduleItems(data as DailyScheduleItem[]);
};

export const fetchFillerTracks = async (): Promise<FillerTrack[]> => {
  if (!isSupabaseConfigured || !supabase) {
    return sortFillerTracks(safeReadLocal<FillerTrack[]>(LOCAL_FILLERS_KEY, []));
  }

  const { data, error } = await supabase
    .from('filler_tracks')
    .select(
      'id, title, audio_url, github_asset_id, duration_seconds, sort_order, is_active, created_at'
    )
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: true });

  if (error || !data) {
    return [];
  }

  return sortFillerTracks(data as FillerTrack[]);
};

/**
 * Lightweight REST bundle fetch used by Admin hydration & fallback flows.
 */
export const fetchListenerBundle = async (): Promise<ListenerProgramBundle> => {
  const [radioState, schedule, fillerTracks] = await Promise.all([
    fetchRadioState(),
    fetchDailySchedule(),
    fetchFillerTracks(),
  ]);
  return { radioState, schedule, fillerTracks };
};

/**
 * Reads the last valid cached listener program bundle from localStorage so
 * the Listener UI renders immediately and survives offline launches/hiccups.
 */
export const readCachedListenerBundle = (): ListenerProgramBundle => {
  const fallback: ListenerProgramBundle = {
    radioState: normalizeRadioState(SEED_RADIO_STATE),
    schedule: sortDailyScheduleItems(SEED_DAILY_SCHEDULE),
    fillerTracks: [],
  };

  if (typeof window === 'undefined') {
    return fallback;
  }

  try {
    const raw = localStorage.getItem(LISTENER_CACHE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<ListenerProgramBundle> | null;
    if (!parsed || typeof parsed !== 'object') return fallback;

    const radioState = normalizeRadioState(parsed.radioState);
    const schedule = Array.isArray(parsed.schedule)
      ? sortDailyScheduleItems(parsed.schedule)
      : fallback.schedule;
    const fillerTracks = Array.isArray(parsed.fillerTracks)
      ? sortFillerTracks(parsed.fillerTracks)
      : [];

    return { radioState, schedule, fillerTracks };
  } catch {
    return fallback;
  }
};

/**
 * Persists the latest valid listener program bundle into localStorage.
 */
export const writeCachedListenerBundle = (
  bundle: ListenerProgramBundle
): void => {
  safeWriteLocal(LISTENER_CACHE_KEY, {
    radioState: bundle.radioState,
    schedule: bundle.schedule,
    fillerTracks: bundle.fillerTracks,
  });
};

/**
 * Fast Live-Check Tier (Tiny Payload, ~237 bytes gzipped):
 * Queries ONLY the minimal live-state columns from `public.radio_state` (1 row).
 * Throws on network/server failure so the caller triggers exponential backoff
 * without overwriting cached listener state.
 */
export const fetchListenerLiveCheckStrict =
  async (): Promise<ListenerLiveCheckSnapshot> => {
    if (!isSupabaseConfigured || !supabase) {
      const localState = normalizeRadioState(
        safeReadLocal<RadioState>(LOCAL_STATE_KEY, SEED_RADIO_STATE)
      );
      return {
        is_live: localState.is_live,
        live_title: localState.live_title,
        live_stream_url: localState.live_stream_url,
        updated_at: localState.updated_at,
      };
    }

    const { data, error } = await supabase
      .from('radio_state')
      .select('is_live, live_title, live_stream_url, updated_at')
      .eq('id', 1)
      .maybeSingle();

    if (error) {
      throw new Error(error.message);
    }

    if (!data) {
      return {
        is_live: SEED_RADIO_STATE.is_live,
        live_title: SEED_RADIO_STATE.live_title,
        live_stream_url: SEED_RADIO_STATE.live_stream_url,
        updated_at: SEED_RADIO_STATE.updated_at,
      };
    }

    const resolvedLiveTitle =
      (typeof data.live_title === 'string' && data.live_title.trim()) ||
      SEED_RADIO_STATE.live_title;

    return {
      is_live: Boolean(data.is_live),
      live_title: resolvedLiveTitle,
      live_stream_url:
        typeof data.live_stream_url === 'string' ? data.live_stream_url : '',
      updated_at:
        typeof data.updated_at === 'string' && data.updated_at
          ? data.updated_at
          : SEED_RADIO_STATE.updated_at,
    };
  };

/**
 * Schedule & Fillers Catalog Tier (Active rows only, minimal listener columns).
 * Uses the Postgres composite indexes on `(is_active, ...)` and throws on error
 * so offline hiccups never wipe cached prayers or filler tracks.
 */
export const fetchListenerCatalogStrict = async (): Promise<{
  schedule: DailyScheduleItem[];
  fillerTracks: FillerTrack[];
}> => {
  if (!isSupabaseConfigured || !supabase) {
    return {
      schedule: sortDailyScheduleItems(
        safeReadLocal<DailyScheduleItem[]>(
          LOCAL_SCHEDULE_KEY,
          SEED_DAILY_SCHEDULE
        )
      ),
      fillerTracks: sortFillerTracks(
        safeReadLocal<FillerTrack[]>(LOCAL_FILLERS_KEY, [])
      ),
    };
  }

  const [scheduleRes, fillersRes] = await Promise.all([
    supabase
      .from('daily_schedule')
      .select(
        'id, title, start_time, sequence_order, audio_url, duration_seconds, is_active, created_at'
      )
      .eq('is_active', true)
      .order('start_time', { ascending: true })
      .order('sequence_order', { ascending: true })
      .order('created_at', { ascending: true }),
    supabase
      .from('filler_tracks')
      .select(
        'id, title, audio_url, duration_seconds, sort_order, is_active, created_at'
      )
      .eq('is_active', true)
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true }),
  ]);

  if (scheduleRes.error) {
    throw new Error(scheduleRes.error.message);
  }
  if (fillersRes.error) {
    throw new Error(fillersRes.error.message);
  }

  return {
    schedule: sortDailyScheduleItems(
      (scheduleRes.data ?? []) as DailyScheduleItem[]
    ),
    fillerTracks: sortFillerTracks((fillersRes.data ?? []) as FillerTrack[]),
  };
};

/**
 * Strict full Listener bundle fetch used on initial load and whenever
 * a live-state change is detected. Throws on network failure so the
 * Listener engine retains cached data and enters exponential backoff.
 */
export const fetchListenerBundleStrict =
  async (): Promise<ListenerProgramBundle> => {
    if (!isSupabaseConfigured || !supabase) {
      const catalog = await fetchListenerCatalogStrict();
      return {
        radioState: normalizeRadioState(
          safeReadLocal<RadioState>(LOCAL_STATE_KEY, SEED_RADIO_STATE)
        ),
        schedule: catalog.schedule,
        fillerTracks: catalog.fillerTracks,
      };
    }

    const [radioRes, catalog] = await Promise.all([
      supabase
        .from('radio_state')
        .select(
          'id, is_live, live_title, live_stream_url, station_name, station_subtitle, logo_url, updated_at'
        )
        .eq('id', 1)
        .maybeSingle(),
      fetchListenerCatalogStrict(),
    ]);

    if (radioRes.error) {
      throw new Error(radioRes.error.message);
    }

    const radioState = radioRes.data
      ? normalizeRadioState(radioRes.data as Partial<RadioState>)
      : normalizeRadioState(SEED_RADIO_STATE);

    return {
      radioState,
      schedule: catalog.schedule,
      fillerTracks: catalog.fillerTracks,
    };
  };

export const updateRadioState = async (
  patch: Partial<Omit<RadioState, 'id'>>
): Promise<RadioState> => {
  const current = await fetchRadioState();
  const next: RadioState = {
    ...current,
    ...patch,
    id: 1,
    updated_at: new Date().toISOString(),
  };

  if (!isSupabaseConfigured || !supabase) {
    safeWriteLocal(LOCAL_STATE_KEY, next);
    return next;
  }

  const { data, error } = await supabase
    .from('radio_state')
    .update({
      is_live: next.is_live,
      live_title: next.live_title,
      live_stream_url: next.live_stream_url,
      station_name: next.station_name,
      station_subtitle: next.station_subtitle,
      logo_url: next.logo_url,
    })
    .eq('id', 1)
    .select(
      'id, is_live, live_title, live_stream_url, station_name, station_subtitle, logo_url, updated_at'
    )
    .single();

  if (error) {
    throw new Error(error.message);
  }

  return normalizeRadioState(data as Partial<RadioState>);
};

// ============================================================================
// Daily Schedule CRUD (Admin App)
// ============================================================================

export const createDailyScheduleItem = async (
  input: Omit<DailyScheduleItem, 'id' | 'created_at'>
): Promise<DailyScheduleItem> => {
  if (!isSupabaseConfigured || !supabase) {
    const existing = safeReadLocal<DailyScheduleItem[]>(
      LOCAL_SCHEDULE_KEY,
      SEED_DAILY_SCHEDULE
    );
    const created: DailyScheduleItem = {
      ...input,
      id: `local-sched-${crypto.randomUUID()}`,
      created_at: new Date().toISOString(),
    };
    safeWriteLocal(
      LOCAL_SCHEDULE_KEY,
      sortDailyScheduleItems([...existing, created])
    );
    return created;
  }

  const { data, error } = await supabase
    .from('daily_schedule')
    .insert(input)
    .select(
      'id, title, start_time, sequence_order, audio_url, github_asset_id, duration_seconds, is_active, created_at'
    )
    .single();

  if (error) {
    throw new Error(error.message);
  }

  return data as DailyScheduleItem;
};

export const updateDailyScheduleItem = async (
  id: string,
  patch: Partial<Omit<DailyScheduleItem, 'id' | 'created_at'>>
): Promise<DailyScheduleItem> => {
  if (!isSupabaseConfigured || !supabase) {
    const existing = safeReadLocal<DailyScheduleItem[]>(
      LOCAL_SCHEDULE_KEY,
      SEED_DAILY_SCHEDULE
    );
    let updatedItem: DailyScheduleItem | null = null;
    const nextList = existing.map((item) => {
      if (item.id !== id) return item;
      updatedItem = { ...item, ...patch };
      return updatedItem;
    });
    if (!updatedItem) {
      throw new Error('الموعد غير موجود في جدول الصلوات.');
    }
    safeWriteLocal(LOCAL_SCHEDULE_KEY, sortDailyScheduleItems(nextList));
    return updatedItem;
  }

  const { data, error } = await supabase
    .from('daily_schedule')
    .update(patch)
    .eq('id', id)
    .select(
      'id, title, start_time, sequence_order, audio_url, github_asset_id, duration_seconds, is_active, created_at'
    )
    .single();

  if (error) {
    throw new Error(error.message);
  }

  return data as DailyScheduleItem;
};

export const deleteDailyScheduleItem = async (id: string): Promise<void> => {
  if (!isSupabaseConfigured || !supabase) {
    const existing = safeReadLocal<DailyScheduleItem[]>(
      LOCAL_SCHEDULE_KEY,
      SEED_DAILY_SCHEDULE
    );
    safeWriteLocal(
      LOCAL_SCHEDULE_KEY,
      existing.filter((item) => item.id !== id)
    );
    return;
  }

  const { error } = await supabase.from('daily_schedule').delete().eq('id', id);
  if (error) {
    throw new Error(error.message);
  }
};

// ============================================================================
// Filler Tracks CRUD & Reordering (Admin App — Audio Between Prayers)
// ============================================================================

export const createFillerTrack = async (
  input: Omit<FillerTrack, 'id' | 'created_at'>
): Promise<FillerTrack> => {
  if (!isSupabaseConfigured || !supabase) {
    const existing = safeReadLocal<FillerTrack[]>(LOCAL_FILLERS_KEY, []);
    const created: FillerTrack = {
      ...input,
      id: `local-filler-${crypto.randomUUID()}`,
      created_at: new Date().toISOString(),
    };
    safeWriteLocal(LOCAL_FILLERS_KEY, sortFillerTracks([...existing, created]));
    return created;
  }

  const { data, error } = await supabase
    .from('filler_tracks')
    .insert(input)
    .select(
      'id, title, audio_url, github_asset_id, duration_seconds, sort_order, is_active, created_at'
    )
    .single();

  if (error) {
    throw new Error(error.message);
  }

  return data as FillerTrack;
};

export const updateFillerTrack = async (
  id: string,
  patch: Partial<Omit<FillerTrack, 'id' | 'created_at'>>
): Promise<FillerTrack> => {
  if (!isSupabaseConfigured || !supabase) {
    const existing = safeReadLocal<FillerTrack[]>(LOCAL_FILLERS_KEY, []);
    let updatedItem: FillerTrack | null = null;
    const nextList = existing.map((item) => {
      if (item.id !== id) return item;
      updatedItem = { ...item, ...patch };
      return updatedItem;
    });
    if (!updatedItem) {
      throw new Error('الملف الصوتي غير موجود في القائمة.');
    }
    safeWriteLocal(LOCAL_FILLERS_KEY, sortFillerTracks(nextList));
    return updatedItem;
  }

  const { data, error } = await supabase
    .from('filler_tracks')
    .update(patch)
    .eq('id', id)
    .select(
      'id, title, audio_url, github_asset_id, duration_seconds, sort_order, is_active, created_at'
    )
    .single();

  if (error) {
    throw new Error(error.message);
  }

  return data as FillerTrack;
};

export const deleteFillerTrack = async (id: string): Promise<void> => {
  if (!isSupabaseConfigured || !supabase) {
    const existing = safeReadLocal<FillerTrack[]>(LOCAL_FILLERS_KEY, []);
    safeWriteLocal(
      LOCAL_FILLERS_KEY,
      existing.filter((item) => item.id !== id)
    );
    return;
  }

  const { error } = await supabase.from('filler_tracks').delete().eq('id', id);
  if (error) {
    throw new Error(error.message);
  }
};

/**
 * Persists an ordered list of filler track sort_order values cleanly in Supabase.
 */
export const reorderFillerTracks = async (
  orderedTracks: FillerTrack[]
): Promise<FillerTrack[]> => {
  const normalized = orderedTracks.map((track, idx) => ({
    ...track,
    sort_order: idx + 1,
  }));

  if (!isSupabaseConfigured || !supabase) {
    safeWriteLocal(LOCAL_FILLERS_KEY, normalized);
    return normalized;
  }

  const updates = normalized.map((track) =>
    supabase!
      .from('filler_tracks')
      .update({ sort_order: track.sort_order })
      .eq('id', track.id)
  );

  const results = await Promise.all(updates);
  const failed = results.find((res) => res.error);
  if (failed?.error) {
    throw new Error(failed.error.message);
  }

  return normalized;
};

/**
 * Sends a lightweight Realtime Broadcast signal so connected listener apps
 * immediately re-fetch updated schedule / filler tracks / live state.
 */
export const notifyRadioProgramUpdated = async (): Promise<void> => {
  if (!isSupabaseConfigured || !supabase) return;
  const channel = supabase.channel('radio-sync');
  try {
    await channel.httpSend('program-updated', { at: Date.now() });
  } catch {
    // Non-blocking broadcast notification; listener polling remains active as fallback
  } finally {
    void supabase.removeChannel(channel);
  }
};

/**
 * Appends a cache-busting query parameter safely when reconnecting a stalled
 * or dropped live stream without breaking URLs that already contain query params.
 */
export const buildReconnectStreamUrl = (
  baseUrl: string,
  timestamp: number = Date.now()
): string => {
  const trimmed = baseUrl.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    parsed.searchParams.set('t', String(timestamp));
    return parsed.toString();
  } catch {
    const separator = trimmed.includes('?') ? '&' : '?';
    return `${trimmed}${separator}t=${timestamp}`;
  }
};
