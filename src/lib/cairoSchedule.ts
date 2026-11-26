import type {
  CairoTimeSnapshot,
  DailyScheduleItem,
  FillerTrack,
  RadioState,
  ResolvedBroadcast,
  ScheduledWindow,
  UpcomingPrayerInfo,
} from '@/types/radio';

const SECONDS_IN_DAY = 86_400;
const HHMM_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;

const ARABIC_DIGITS = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];

export const toArabicDigits = (value: string | number): string =>
  String(value).replace(/\d/g, (digit) => ARABIC_DIGITS[Number(digit)] ?? digit);

const pad2 = (n: number): string => String(n).padStart(2, '0');

export const isValidStartTime = (value: string): boolean =>
  HHMM_REGEX.test(value.trim());

export const parseStartTimeToSeconds = (hhmm: string): number => {
  const match = HHMM_REGEX.exec(hhmm.trim());
  if (!match) return 0;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  return hours * 3600 + minutes * 60;
};

/**
 * Formats 24-hour 'HH:MM' into warm Arabic 12-hour clock text (e.g. '06:00' -> '٦:٠٠ ص').
 */
export const formatStartTimeArabic = (hhmm: string): string => {
  const match = HHMM_REGEX.exec(hhmm.trim());
  if (!match) return toArabicDigits(hhmm);
  const h24 = Number(match[1]);
  const min = Number(match[2]);
  const period = h24 >= 12 ? 'م' : 'ص';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${toArabicDigits(h12)}:${toArabicDigits(pad2(min))} ${period}`;
};

/**
 * Formats seconds of day into Arabic digital clock with seconds (e.g. '٠٦:٠٠:١٥ ص').
 */
export const formatCairoClockArabic = (
  hours24: number,
  minutes: number,
  seconds: number
): string => {
  const period = hours24 >= 12 ? 'م' : 'ص';
  const h12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
  return `${toArabicDigits(pad2(h12))}:${toArabicDigits(pad2(minutes))}:${toArabicDigits(pad2(seconds))} ${period}`;
};

const cairoFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Africa/Cairo',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

/**
 * Extracts exact current Egypt time (Africa/Cairo) regardless of user's device timezone.
 */
export const getCairoTimeSnapshot = (now: Date = new Date()): CairoTimeSnapshot => {
  const parts = cairoFormatter.formatToParts(now);
  const readPart = (type: Intl.DateTimeFormatPartTypes): number => {
    const raw = parts.find((p) => p.type === type)?.value ?? '0';
    const parsed = Number.parseInt(raw, 10);
    return Number.isFinite(parsed) ? parsed : 0;
  };

  const hours = readPart('hour') % 24;
  const minutes = readPart('minute') % 60;
  const seconds = readPart('second') % 60;
  const secondsSinceMidnight = hours * 3600 + minutes * 60 + seconds;
  const arabicPeriod: 'ص' | 'م' = hours >= 12 ? 'م' : 'ص';
  const h12 = hours % 12 === 0 ? 12 : hours % 12;
  const formattedArabicDigits = `${toArabicDigits(pad2(h12))}:${toArabicDigits(pad2(minutes))}:${toArabicDigits(pad2(seconds))}`;

  return {
    hours,
    minutes,
    seconds,
    secondsSinceMidnight,
    formattedArabicDigits,
    arabicPeriod,
    formattedArabicClock: `${formattedArabicDigits} ${arabicPeriod}`,
    formatted24h: `${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)}`,
  };
};

/**
 * Sorts daily schedule items deterministically by start_time ascending,
 * then sequence_order ascending.
 */
export const sortDailyScheduleItems = (
  items: DailyScheduleItem[]
): DailyScheduleItem[] =>
  [...items].sort((a, b) => {
    const timeDiff =
      parseStartTimeToSeconds(a.start_time) -
      parseStartTimeToSeconds(b.start_time);
    if (timeDiff !== 0) return timeDiff;
    const seqDiff = a.sequence_order - b.sequence_order;
    if (seqDiff !== 0) return seqDiff;
    return (a.created_at ?? a.id).localeCompare(b.created_at ?? b.id);
  });

/**
 * Builds the 24-hour cumulative scheduled playback windows for all active prayers.
 * Items sharing the same `start_time` chain back-to-back in `sequence_order`.
 * If one group's cumulative length extends past the next distinct `start_time`,
 * the explicit next `start_time` takes precedence cleanly.
 */
export const buildDailyTimeline = (
  items: DailyScheduleItem[]
): ScheduledWindow[] => {
  const activeSorted = sortDailyScheduleItems(
    items.filter((item) => item.is_active && isValidStartTime(item.start_time))
  );

  // Group by start_time preserving sorted chronological order
  const groups: Array<{ startTime: string; startSec: number; items: DailyScheduleItem[] }> = [];
  for (const item of activeSorted) {
    const startSec = parseStartTimeToSeconds(item.start_time);
    const lastGroup = groups[groups.length - 1];
    if (lastGroup && lastGroup.startTime === item.start_time) {
      lastGroup.items.push(item);
    } else {
      groups.push({ startTime: item.start_time, startSec, items: [item] });
    }
  }

  const windows: ScheduledWindow[] = [];

  for (let gIdx = 0; gIdx < groups.length; gIdx += 1) {
    const group = groups[gIdx];
    const nextGroupStartSec =
      gIdx + 1 < groups.length ? groups[gIdx + 1].startSec : SECONDS_IN_DAY;

    let cursor = group.startSec;

    for (const item of group.items) {
      if (cursor >= nextGroupStartSec) break;
      const duration = Math.max(10, Math.round(item.duration_seconds));
      const endSeconds = Math.min(cursor + duration, nextGroupStartSec);
      windows.push({
        item,
        startSeconds: cursor,
        endSeconds,
        groupStartTime: group.startTime,
      });
      cursor = endSeconds;
    }
  }

  return windows;
};

export const formatSecondsToArabicTime = (
  secondsSinceMidnight: number
): string => {
  const safe = ((Math.floor(secondsSinceMidnight) % SECONDS_IN_DAY) + SECONDS_IN_DAY) % SECONDS_IN_DAY;
  const h24 = Math.floor(safe / 3600);
  const min = Math.floor((safe % 3600) / 60);
  const period = h24 >= 12 ? 'م' : 'ص';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${toArabicDigits(h12)}:${toArabicDigits(pad2(min))} ${period}`;
};

/**
 * Finds the next scheduled prayer strictly after `secondsSinceMidnight`.
 * Wraps to tomorrow's first active prayer if all today's slots have already begun.
 */
export const findNextScheduledPrayer = (
  timeline: ScheduledWindow[],
  secondsSinceMidnight: number
): UpcomingPrayerInfo | null => {
  if (timeline.length === 0) return null;

  const upcomingToday = timeline.find(
    (win) => win.startSeconds > secondsSinceMidnight
  );

  if (upcomingToday) {
    return {
      item: upcomingToday.item,
      formattedStartTime: formatSecondsToArabicTime(upcomingToday.startSeconds),
      secondsUntilStart: upcomingToday.startSeconds - secondsSinceMidnight,
      isTomorrow: false,
    };
  }

  const firstTomorrow = timeline[0];
  return {
    item: firstTomorrow.item,
    formattedStartTime: formatSecondsToArabicTime(firstTomorrow.startSeconds),
    secondsUntilStart:
      SECONDS_IN_DAY - secondsSinceMidnight + firstTomorrow.startSeconds,
    isTomorrow: true,
  };
};

export const getActiveFillerTracks = (tracks: FillerTrack[]): FillerTrack[] =>
  tracks
    .filter((t) => t.is_active && t.audio_url.trim().length > 0)
    .sort((a, b) => {
      const orderDiff = a.sort_order - b.sort_order;
      if (orderDiff !== 0) return orderDiff;
      return (a.created_at ?? a.id).localeCompare(b.created_at ?? b.id);
    });

/**
 * Computes the synchronized entry track & offset inside the active filler pool
 * for the given Egypt-time second of the day.
 */
export const computeSynchronizedFiller = (
  activeFillers: FillerTrack[],
  secondsSinceMidnight: number
): { track: FillerTrack; index: number; offsetSeconds: number } | null => {
  if (activeFillers.length === 0) return null;

  const totalDuration = activeFillers.reduce(
    (sum, t) => sum + Math.max(10, Math.round(t.duration_seconds)),
    0
  );

  let pos = Math.max(0, secondsSinceMidnight) % totalDuration;
  for (let i = 0; i < activeFillers.length; i += 1) {
    const dur = Math.max(10, Math.round(activeFillers[i].duration_seconds));
    if (pos < dur) {
      return { track: activeFillers[i], index: i, offsetSeconds: pos };
    }
    pos -= dur;
  }

  return { track: activeFillers[0], index: 0, offsetSeconds: 0 };
};

/**
 * Core Priority Resolver for the 24/7 Cairo-Time Church Radio:
 *   Priority 1: Live Broadcast (`radioState.is_live && live_stream_url`)
 *   Priority 2: Active Scheduled Daily Prayer (including sequential chaining)
 *   Priority 3: Admin Filler Tracks Loop (empty time gaps between prayers)
 *   Fallback:   Idle (if no filler tracks exist yet)
 */
export const resolveBroadcastAtCairoSecond = (params: {
  radioState: RadioState;
  schedule: DailyScheduleItem[];
  fillerTracks: FillerTrack[];
  secondsSinceMidnight: number;
}): ResolvedBroadcast => {
  const { radioState, schedule, fillerTracks, secondsSinceMidnight } = params;
  const timeline = buildDailyTimeline(schedule);
  const nextPrayer = findNextScheduledPrayer(timeline, secondsSinceMidnight);

  // Priority 1: Optional Live Broadcast Override
  const liveUrl = radioState.live_stream_url?.trim() ?? '';
  if (radioState.is_live && liveUrl.length > 0) {
    return {
      mode: 'live',
      title:
        radioState.live_title?.trim() || 'بث مباشر — راديو المنجلية الأرثوذكسية',
      audioUrl: liveUrl,
      offsetSeconds: 0,
      activeScheduleItem: null,
      activeFillerTrack: null,
      activeFillerIndex: -1,
      nextPrayer,
    };
  }

  // Priority 2: Scheduled Daily Prayer Window (with chained sequences)
  const activeWindow = timeline.find(
    (win) =>
      secondsSinceMidnight >= win.startSeconds &&
      secondsSinceMidnight < win.endSeconds
  );

  if (activeWindow) {
    return {
      mode: 'scheduled',
      title: activeWindow.item.title,
      audioUrl: activeWindow.item.audio_url.trim(),
      offsetSeconds: secondsSinceMidnight - activeWindow.startSeconds,
      activeScheduleItem: activeWindow.item,
      activeFillerTrack: null,
      activeFillerIndex: -1,
      nextPrayer,
    };
  }

  // Priority 3: Admin Filler Tracks Loop (Empty Time Gaps Only)
  const activeFillers = getActiveFillerTracks(fillerTracks);
  const fillerPick = computeSynchronizedFiller(
    activeFillers,
    secondsSinceMidnight
  );

  if (fillerPick) {
    return {
      mode: 'filler',
      title: fillerPick.track.title,
      audioUrl: fillerPick.track.audio_url.trim(),
      offsetSeconds: fillerPick.offsetSeconds,
      activeScheduleItem: null,
      activeFillerTrack: fillerPick.track,
      activeFillerIndex: fillerPick.index,
      nextPrayer,
    };
  }

  return {
    mode: 'idle',
    title: 'لا توجد صلاة جارية الآن',
    audioUrl: '',
    offsetSeconds: 0,
    activeScheduleItem: null,
    activeFillerTrack: null,
    activeFillerIndex: -1,
    nextPrayer,
  };
};

export const resolveBroadcastNow = (params: {
  radioState: RadioState;
  schedule: DailyScheduleItem[];
  fillerTracks: FillerTrack[];
  now?: Date;
}): { cairoTime: CairoTimeSnapshot; resolved: ResolvedBroadcast } => {
  const cairoTime = getCairoTimeSnapshot(params.now);
  const resolved = resolveBroadcastAtCairoSecond({
    radioState: params.radioState,
    schedule: params.schedule,
    fillerTracks: params.fillerTracks,
    secondsSinceMidnight: cairoTime.secondsSinceMidnight,
  });
  return { cairoTime, resolved };
};

export const formatDurationArabicMinutes = (seconds: number): string => {
  const totalMinutes = Math.max(1, Math.round(seconds / 60));
  return `${toArabicDigits(totalMinutes)} د`;
};
