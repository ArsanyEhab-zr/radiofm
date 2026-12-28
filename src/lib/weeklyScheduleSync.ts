import { SEED_DAILY_SCHEDULE } from '@/config/station';
import { parseStartTimeToSeconds } from '@/lib/cairoSchedule';
import { deleteGithubReleaseAsset } from '@/lib/githubAudioUpload';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import type { DayOfWeek, WeeklyScheduleItem } from '@/types/radio';

const LOCAL_WEEKLY_SCHEDULE_KEY = 'church_radio_weekly_schedule_v1';

export interface WeekDayMeta {
  dow: DayOfWeek;
  nameAr: string;
}

/**
 * Egyptian week order: Saturday (6) -> Friday (5), matching Postgres EXTRACT(DOW) & JS Date.getDay():
 * 0=Sunday, 1=Monday, 2=Tuesday, 3=Wednesday, 4=Thursday, 5=Friday, 6=Saturday.
 */
export const EGYPTIAN_WEEK_DAYS: readonly WeekDayMeta[] = [
  { dow: 6, nameAr: 'السبت' },
  { dow: 0, nameAr: 'الأحد' },
  { dow: 1, nameAr: 'الإثنين' },
  { dow: 2, nameAr: 'الثلاثاء' },
  { dow: 3, nameAr: 'الأربعاء' },
  { dow: 4, nameAr: 'الخميس' },
  { dow: 5, nameAr: 'الجمعة' },
] as const;

const DAY_NAME_BY_DOW: Record<DayOfWeek, string> = {
  0: 'الأحد',
  1: 'الإثنين',
  2: 'الثلاثاء',
  3: 'الأربعاء',
  4: 'الخميس',
  5: 'الجمعة',
  6: 'السبت',
};

const WEEKDAY_SHORT_TO_DOW: Record<string, DayOfWeek> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

const cairoWeekdayFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Africa/Cairo',
  weekday: 'short',
});

/**
 * Computes current Cairo day-of-week (0=Sun .. 6=Sat) independent of device timezone.
 */
export const getCairoDayOfWeek = (now: Date = new Date()): DayOfWeek => {
  const short = cairoWeekdayFormatter.format(now);
  return WEEKDAY_SHORT_TO_DOW[short] ?? (now.getDay() as DayOfWeek);
};

export const getArabicDayName = (dow: DayOfWeek): string =>
  DAY_NAME_BY_DOW[dow] ?? 'اليوم';

export const sortWeeklyScheduleItems = (
  items: WeeklyScheduleItem[]
): WeeklyScheduleItem[] =>
  [...items].sort((a, b) => {
    const timeDiff =
      parseStartTimeToSeconds(a.start_time) -
      parseStartTimeToSeconds(b.start_time);
    if (timeDiff !== 0) return timeDiff;
    const seqDiff = a.sequence_order - b.sequence_order;
    if (seqDiff !== 0) return seqDiff;
    return (a.created_at ?? a.id).localeCompare(b.created_at ?? b.id);
  });

const WEEKLY_SCHEDULE_COLUMNS =
  'id, day_of_week, title, start_time, sequence_order, audio_url, github_asset_id, duration_seconds, is_active, is_pinned, created_at';

const buildLocalSeedWeeklySchedule = (): WeeklyScheduleItem[] => {
  const rows: WeeklyScheduleItem[] = [];
  for (const { dow } of EGYPTIAN_WEEK_DAYS) {
    for (const item of SEED_DAILY_SCHEDULE) {
      rows.push({
        ...item,
        id: `local-weekly-${dow}-${item.id}`,
        day_of_week: dow,
        is_pinned: false,
      });
    }
  }
  return rows;
};

const safeReadLocalWeekly = (): WeeklyScheduleItem[] => {
  try {
    const raw = localStorage.getItem(LOCAL_WEEKLY_SCHEDULE_KEY);
    if (!raw) return buildLocalSeedWeeklySchedule();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? (parsed as WeeklyScheduleItem[]).map((item) => ({
          ...item,
          is_pinned: Boolean(item.is_pinned),
        }))
      : buildLocalSeedWeeklySchedule();
  } catch {
    return buildLocalSeedWeeklySchedule();
  }
};

const safeWriteLocalWeekly = (items: WeeklyScheduleItem[]): void => {
  try {
    localStorage.setItem(LOCAL_WEEKLY_SCHEDULE_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors in demo mode
  }
};

export interface SyncTodayScheduleResult {
  synced: boolean;
  skipped: boolean;
  cairo_date?: string;
  day_of_week?: number;
  row_count?: number;
  synced_at?: string;
}

export interface ReplacedAssetRef {
  audio_url: string;
  github_asset_id: number | null;
}

export interface CopyWeeklyScheduleResult {
  copied_days: DayOfWeek[];
  copied_rows: number;
  synced_today: boolean;
  replaced_assets: ReplacedAssetRef[];
}

export const fetchAllWeeklySchedule = async (): Promise<
  WeeklyScheduleItem[]
> => {
  if (!isSupabaseConfigured || !supabase) {
    return safeReadLocalWeekly();
  }

  const { data, error } = await supabase
    .from('weekly_schedule')
    .select(WEEKLY_SCHEDULE_COLUMNS)
    .order('day_of_week', { ascending: true })
    .order('start_time', { ascending: true })
    .order('sequence_order', { ascending: true })
    .order('created_at', { ascending: true });

  if (error) {
    throw new Error(error.message);
  }

  return ((data ?? []) as WeeklyScheduleItem[]).map((row) => ({
    ...row,
    is_pinned: Boolean(row.is_pinned),
  }));
};

export const createWeeklyScheduleItem = async (
  input: Omit<WeeklyScheduleItem, 'id' | 'created_at'>
): Promise<WeeklyScheduleItem> => {
  const payload = {
    ...input,
    is_pinned: Boolean(input.is_pinned),
  };

  if (!isSupabaseConfigured || !supabase) {
    const existing = safeReadLocalWeekly();
    const created: WeeklyScheduleItem = {
      ...payload,
      id: `local-weekly-${crypto.randomUUID()}`,
      created_at: new Date().toISOString(),
    };
    safeWriteLocalWeekly([...existing, created]);
    return created;
  }

  const { data, error } = await supabase
    .from('weekly_schedule')
    .insert(payload)
    .select(WEEKLY_SCHEDULE_COLUMNS)
    .single();

  if (error) {
    throw new Error(error.message);
  }

  return {
    ...(data as WeeklyScheduleItem),
    is_pinned: Boolean((data as WeeklyScheduleItem).is_pinned),
  };
};

export const updateWeeklyScheduleItem = async (
  id: string,
  patch: Partial<Omit<WeeklyScheduleItem, 'id' | 'created_at'>>
): Promise<WeeklyScheduleItem> => {
  if (!isSupabaseConfigured || !supabase) {
    const existing = safeReadLocalWeekly();
    let updatedItem: WeeklyScheduleItem | null = null;
    const nextList = existing.map((item) => {
      if (item.id !== id) return item;
      updatedItem = { ...item, ...patch };
      return updatedItem;
    });
    if (!updatedItem) {
      throw new Error('الموعد غير موجود في الجدول الأسبوعي.');
    }
    safeWriteLocalWeekly(nextList);
    return updatedItem;
  }

  const { data, error } = await supabase
    .from('weekly_schedule')
    .update(patch)
    .eq('id', id)
    .select(WEEKLY_SCHEDULE_COLUMNS)
    .single();

  if (error) {
    throw new Error(error.message);
  }

  return {
    ...(data as WeeklyScheduleItem),
    is_pinned: Boolean((data as WeeklyScheduleItem).is_pinned),
  };
};

export const deleteWeeklyScheduleItem = async (id: string): Promise<void> => {
  if (!isSupabaseConfigured || !supabase) {
    const existing = safeReadLocalWeekly();
    safeWriteLocalWeekly(existing.filter((item) => item.id !== id));
    return;
  }

  const { error } = await supabase
    .from('weekly_schedule')
    .delete()
    .eq('id', id);

  if (error) {
    throw new Error(error.message);
  }
};

/**
 * Invokes the atomic Postgres RPC `public.sync_today_schedule_from_weekly(p_force)`
 * to immediately propagate today's Cairo day schedule to `daily_schedule` & touch `radio_state.updated_at`.
 */
export const syncTodayScheduleFromWeekly = async (
  force = true
): Promise<SyncTodayScheduleResult> => {
  if (!isSupabaseConfigured || !supabase) {
    return {
      synced: true,
      skipped: false,
      day_of_week: getCairoDayOfWeek(),
    };
  }

  const { data, error } = await supabase.rpc(
    'sync_today_schedule_from_weekly',
    { p_force: force }
  );

  if (error) {
    throw new Error(error.message);
  }

  return (data ?? { synced: true, skipped: false }) as SyncTodayScheduleResult;
};

/**
 * Atomically copies all schedule rows from `sourceDow` into `targetDows` (replacing each target day's rows).
 * If today's Cairo day is among `targetDows`, the Postgres RPC automatically syncs `daily_schedule` too.
 */
export const copyWeeklyScheduleDay = async (
  sourceDow: DayOfWeek,
  targetDows: DayOfWeek[]
): Promise<CopyWeeklyScheduleResult> => {
  const uniqueTargets = Array.from(
    new Set(targetDows.filter((d) => d !== sourceDow))
  ) as DayOfWeek[];

  if (uniqueTargets.length === 0) {
    return {
      copied_days: [],
      copied_rows: 0,
      synced_today: false,
      replaced_assets: [],
    };
  }

  if (!isSupabaseConfigured || !supabase) {
    const existing = safeReadLocalWeekly();
    const targetSet = new Set<DayOfWeek>(uniqueTargets);
    const sourceRows = existing.filter((row) => row.day_of_week === sourceDow);
    const remaining = existing.filter((row) => !targetSet.has(row.day_of_week));
    const inserted: WeeklyScheduleItem[] = [];
    for (const targetDow of uniqueTargets) {
      for (const src of sourceRows) {
        inserted.push({
          ...src,
          id: `local-weekly-${crypto.randomUUID()}`,
          day_of_week: targetDow,
          created_at: new Date().toISOString(),
        });
      }
    }
    safeWriteLocalWeekly([...remaining, ...inserted]);
    return {
      copied_days: uniqueTargets,
      copied_rows: inserted.length,
      synced_today: targetSet.has(getCairoDayOfWeek()),
      replaced_assets: [],
    };
  }

  const { data, error } = await supabase.rpc('copy_weekly_schedule_day', {
    p_source_dow: sourceDow,
    p_target_dows: uniqueTargets,
  });

  if (error) {
    throw new Error(error.message);
  }

  const raw = (data ?? {}) as Partial<CopyWeeklyScheduleResult>;
  return {
    copied_days: Array.isArray(raw.copied_days) ? raw.copied_days : uniqueTargets,
    copied_rows: typeof raw.copied_rows === 'number' ? raw.copied_rows : 0,
    synced_today: Boolean(raw.synced_today),
    replaced_assets: Array.isArray(raw.replaced_assets)
      ? raw.replaced_assets
      : [],
  };
};

export interface ApplyWeeklyDayTimeUpdate {
  id: string;
  start_time: string;
  sequence_order: number;
}

export interface ApplyWeeklyDayTimesResult {
  day_of_week: DayOfWeek;
  updated_count: number;
  synced_today: boolean;
}

/**
 * Atomically updates `start_time` and `sequence_order` for unpinned rows of a single weekday
 * via the Postgres RPC `public.apply_weekly_day_times`.
 * Automatically syncs `daily_schedule` if `dayOfWeek` is today's Cairo weekday.
 */
export const applyWeeklyDayTimes = async (
  dayOfWeek: DayOfWeek,
  updates: ApplyWeeklyDayTimeUpdate[]
): Promise<ApplyWeeklyDayTimesResult> => {
  if (updates.length === 0) {
    return {
      day_of_week: dayOfWeek,
      updated_count: 0,
      synced_today: false,
    };
  }

  if (!isSupabaseConfigured || !supabase) {
    const existing = safeReadLocalWeekly();
    const byId = new Map(updates.map((u) => [u.id, u]));
    let updatedCount = 0;
    const nextList = existing.map((item) => {
      if (item.day_of_week !== dayOfWeek || item.is_pinned) return item;
      const patch = byId.get(item.id);
      if (!patch) return item;
      updatedCount += 1;
      return {
        ...item,
        start_time: patch.start_time,
        sequence_order: patch.sequence_order,
      };
    });
    safeWriteLocalWeekly(nextList);
    return {
      day_of_week: dayOfWeek,
      updated_count: updatedCount,
      synced_today: updatedCount > 0 && dayOfWeek === getCairoDayOfWeek(),
    };
  }

  const { data, error } = await supabase.rpc('apply_weekly_day_times', {
    p_day_of_week: dayOfWeek,
    p_updates: updates,
  });

  if (error) {
    throw new Error(error.message);
  }

  const raw = (data ?? {}) as Partial<ApplyWeeklyDayTimesResult>;
  return {
    day_of_week:
      typeof raw.day_of_week === 'number'
        ? (raw.day_of_week as DayOfWeek)
        : dayOfWeek,
    updated_count:
      typeof raw.updated_count === 'number' ? raw.updated_count : updates.length,
    synced_today: Boolean(raw.synced_today),
  };
};

/**
 * Counts how many rows across `weekly_schedule`, `daily_schedule`, and `filler_tracks`
 * still reference the exact `audio_url`.
 * Returns `-1` on any error so callers fail-safe and NEVER delete an asset that might still be in use.
 */
export const countAudioUrlReferences = async (
  audioUrl: string
): Promise<number> => {
  const trimmed = audioUrl.trim();
  if (!trimmed || !isSupabaseConfigured || !supabase) {
    return -1;
  }

  const [weeklyRes, dailyRes, fillerRes] = await Promise.all([
    supabase
      .from('weekly_schedule')
      .select('id', { count: 'exact', head: true })
      .eq('audio_url', trimmed),
    supabase
      .from('daily_schedule')
      .select('id', { count: 'exact', head: true })
      .eq('audio_url', trimmed),
    supabase
      .from('filler_tracks')
      .select('id', { count: 'exact', head: true })
      .eq('audio_url', trimmed),
  ]);

  if (
    weeklyRes.error ||
    dailyRes.error ||
    fillerRes.error ||
    weeklyRes.count === null ||
    dailyRes.count === null ||
    fillerRes.count === null
  ) {
    return -1;
  }

  return weeklyRes.count + dailyRes.count + fillerRes.count;
};

/**
 * CRITICAL SHARED-AUDIO DELETION GUARD:
 * Deletes a remote GitHub Release audio asset ONLY when reference count across
 * `weekly_schedule`, `daily_schedule`, and `filler_tracks` is strictly 0.
 * Never breaks another day's prayer or filler track sharing the same MP3.
 */
export const deleteGithubAudioAssetIfUnreferenced = async (
  assetId: number | null | undefined,
  audioUrl: string | null | undefined
): Promise<boolean> => {
  const trimmedUrl = (audioUrl ?? '').trim();
  if (!trimmedUrl) {
    return false;
  }

  const remainingRefs = await countAudioUrlReferences(trimmedUrl);
  if (remainingRefs !== 0) {
    return false;
  }

  await deleteGithubReleaseAsset(assetId, trimmedUrl);
  return true;
};
