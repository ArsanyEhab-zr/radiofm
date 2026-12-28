export interface RadioState {
  id: number;
  is_live: boolean;
  live_title: string;
  live_stream_url: string;
  station_name: string;
  station_subtitle: string;
  logo_url: string;
  updated_at: string;
}

export interface DailyScheduleItem {
  id: string;
  title: string;
  /** 24-hour Cairo time in 'HH:MM' format (e.g. '00:00', '06:00', '17:00') */
  start_time: string;
  /** Chaining order for items sharing the same start_time (1, 2, 3, ...) */
  sequence_order: number;
  audio_url: string;
  github_asset_id?: number | null;
  duration_seconds: number;
  is_active: boolean;
  created_at?: string;
}

/** Standard Postgres EXTRACT(DOW) & JS Date.getDay() mapping: 0=Sun .. 6=Sat */
export type DayOfWeek = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export interface WeeklyScheduleItem extends DailyScheduleItem {
  day_of_week: DayOfWeek;
  is_pinned: boolean;
}

export interface ReusableAudioOption {
  audio_url: string;
  title: string;
  github_asset_id: number | null;
  duration_seconds: number;
  daysUsed: DayOfWeek[];
}

export interface FillerTrack {
  id: string;
  title: string;
  audio_url: string;
  github_asset_id?: number | null;
  duration_seconds: number;
  sort_order: number;
  is_active: boolean;
  created_at?: string;
}

export interface CairoTimeSnapshot {
  hours: number;
  minutes: number;
  seconds: number;
  secondsSinceMidnight: number;
  formattedArabicDigits: string;
  arabicPeriod: 'ص' | 'م';
  formattedArabicClock: string;
  formatted24h: string;
}

export interface ScheduledWindow {
  item: DailyScheduleItem;
  startSeconds: number;
  endSeconds: number;
  groupStartTime: string;
}

export interface UpcomingPrayerInfo {
  item: DailyScheduleItem;
  formattedStartTime: string;
  secondsUntilStart: number;
  isTomorrow: boolean;
}

export type BroadcastMode = 'live' | 'scheduled' | 'filler' | 'idle';

export interface ResolvedBroadcast {
  mode: BroadcastMode;
  title: string;
  audioUrl: string;
  offsetSeconds: number;
  activeScheduleItem: DailyScheduleItem | null;
  activeFillerTrack: FillerTrack | null;
  activeFillerIndex: number;
  nextPrayer: UpcomingPrayerInfo | null;
}

export type PlayerConnectionStatus =
  | 'off'
  | 'tuning'
  | 'playing_live'
  | 'playing_scheduled'
  | 'playing_filler'
  | 'empty'
  | 'error';

export interface ToastNotice {
  id: string;
  message: string;
  tone: 'brass' | 'live' | 'warning';
}
