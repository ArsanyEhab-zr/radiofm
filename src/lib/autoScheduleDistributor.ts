import {
  formatStartTimeArabic,
  isValidStartTime,
  parseStartTimeToSeconds,
} from '@/lib/cairoSchedule';
import type { WeeklyScheduleItem } from '@/types/radio';

export const SECONDS_IN_DAY = 86_400;
const MIN_SLOT_SECONDS = 60;

export interface TimeInterval {
  startSec: number;
  endSec: number;
}

export interface FreeGap {
  startSec: number;
  endSec: number;
  durationSec: number;
}

export interface AutoTrackInput {
  id: string;
  title: string;
  durationSeconds: number;
}

export interface PlacedAutoTrack extends AutoTrackInput {
  startSec: number;
  endSec: number;
  slotDurationSec: number;
  startTime: string;
  endTime: string;
  sequenceOrder: number;
}

export interface UnplacedAutoTrack extends AutoTrackInput {
  slotDurationSec: number;
  reason: string;
}

export interface FindAutoSlotsOptions {
  /** Earliest allowed start second of the day (default 0 = 00:00). */
  minStartSec?: number;
}

export interface FindAutoSlotsResult {
  placed: PlacedAutoTrack[];
  unplaced: UnplacedAutoTrack[];
  initialFreeGaps: FreeGap[];
  remainingFreeGaps: FreeGap[];
  remainingFreeSeconds: number;
}

export interface RebalancedItemUpdate {
  id: string;
  title: string;
  oldStartTime: string;
  newStartTime: string;
  oldSequenceOrder: number;
  newSequenceOrder: number;
  endTime: string;
  durationSeconds: number;
  changed: boolean;
}

export interface RebalanceUnplacedItem {
  id: string;
  title: string;
  oldStartTime: string;
  durationSeconds: number;
  reason: string;
}

export interface RebalanceDayResult {
  updates: RebalancedItemUpdate[];
  unplaced: RebalanceUnplacedItem[];
  pinnedCount: number;
  inactiveCount: number;
  changedCount: number;
  remainingFreeSeconds: number;
}

export type ScheduleSlotSourceItem = Pick<
  WeeklyScheduleItem,
  | 'id'
  | 'title'
  | 'start_time'
  | 'sequence_order'
  | 'duration_seconds'
  | 'is_active'
  | 'is_pinned'
  | 'created_at'
>;

const pad2 = (n: number): string => String(n).padStart(2, '0');

/**
 * Computes effective slot duration in whole minutes (seconds multiple of 60)
 * so minute-precision `HH:MM` start times NEVER overlap by partial seconds.
 * Minimum 60s if duration is missing, non-finite, or <= 0.
 */
export const computeEffectiveSlotSeconds = (
  durationSeconds: number
): number => {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    return MIN_SLOT_SECONDS;
  }
  return Math.max(MIN_SLOT_SECONDS, Math.ceil(durationSeconds / 60) * 60);
};

/**
 * Formats seconds since midnight [0 .. 86340] into strict 'HH:MM' 24-hour Cairo format.
 */
export const formatSecondsToHHMM = (seconds: number): string => {
  const clamped = Math.max(
    0,
    Math.min(SECONDS_IN_DAY - 60, Math.floor(seconds / 60) * 60)
  );
  const hours = Math.floor(clamped / 3600);
  const minutes = Math.floor((clamped % 3600) / 60);
  return `${pad2(hours)}:${pad2(minutes)}`;
};

/**
 * Formats an interval end second [0 .. 86400] into 'HH:MM' (or '24:00' at exact midnight).
 */
export const formatEndSecondsToHHMM = (seconds: number): string => {
  if (seconds >= SECONDS_IN_DAY) {
    return '24:00';
  }
  return formatSecondsToHHMM(seconds);
};

/**
 * Formats an interval end time into warm Arabic 12-hour text (handling 24:00 cleanly).
 */
export const formatEndTimeArabic = (endHHMM: string): string => {
  if (endHHMM === '24:00') {
    return '١٢:٠٠ ص (نهاية اليوم)';
  }
  return formatStartTimeArabic(endHHMM);
};

const sortByScheduleOrder = <
  T extends Pick<
    WeeklyScheduleItem,
    'id' | 'start_time' | 'sequence_order' | 'created_at'
  >,
>(
  items: ReadonlyArray<T>
): T[] =>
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
 * Converts a list of active schedule items into normalized, sorted, merged
 * occupied intervals `[startSec, endSec]` within `[0, 86400]`.
 *
 * Items sharing the same `start_time` chain back-to-back in `sequence_order`
 * just like `buildDailyTimeline` in `cairoSchedule.ts`.
 */
export const computeOccupiedIntervals = (
  items: ReadonlyArray<
    Pick<
      WeeklyScheduleItem,
      | 'id'
      | 'start_time'
      | 'sequence_order'
      | 'duration_seconds'
      | 'is_active'
      | 'created_at'
    >
  >
): TimeInterval[] => {
  const activeValid = sortByScheduleOrder(
    items.filter((item) => item.is_active && isValidStartTime(item.start_time))
  );

  if (activeValid.length === 0) {
    return [];
  }

  // Group items sharing the same start_time so chained prayers occupy their full combined span
  const rawIntervals: TimeInterval[] = [];
  let i = 0;
  while (i < activeValid.length) {
    const groupStartTime = activeValid[i].start_time;
    const groupStartSec = parseStartTimeToSeconds(groupStartTime);
    let cursor = groupStartSec;

    while (
      i < activeValid.length &&
      activeValid[i].start_time === groupStartTime
    ) {
      const slotLen = computeEffectiveSlotSeconds(
        activeValid[i].duration_seconds
      );
      cursor = Math.min(SECONDS_IN_DAY, cursor + slotLen);
      i += 1;
    }

    if (cursor > groupStartSec) {
      rawIntervals.push({ startSec: groupStartSec, endSec: cursor });
    }
  }

  // Sort and merge overlapping or directly adjacent intervals
  rawIntervals.sort((a, b) => a.startSec - b.startSec || a.endSec - b.endSec);

  const merged: TimeInterval[] = [];
  for (const interval of rawIntervals) {
    const prev = merged[merged.length - 1];
    if (prev && interval.startSec <= prev.endSec) {
      prev.endSec = Math.max(prev.endSec, interval.endSec);
    } else {
      merged.push({ ...interval });
    }
  }

  return merged;
};

/**
 * Computes sorted free gaps across `[minStartSec, 86400]` given merged occupied intervals.
 */
export const computeFreeGapsFromOccupied = (
  occupied: ReadonlyArray<TimeInterval>,
  minStartSec = 0
): FreeGap[] => {
  const startBoundary = Math.min(
    SECONDS_IN_DAY,
    Math.max(0, Math.ceil(minStartSec / 60) * 60)
  );
  if (startBoundary >= SECONDS_IN_DAY) {
    return [];
  }

  const gaps: FreeGap[] = [];
  let cursor = startBoundary;

  for (const block of occupied) {
    if (block.endSec <= cursor) {
      continue;
    }
    if (block.startSec >= SECONDS_IN_DAY) {
      break;
    }
    if (block.startSec > cursor) {
      gaps.push({
        startSec: cursor,
        endSec: block.startSec,
        durationSec: block.startSec - cursor,
      });
    }
    cursor = Math.max(cursor, Math.min(SECONDS_IN_DAY, block.endSec));
  }

  if (cursor < SECONDS_IN_DAY) {
    gaps.push({
      startSec: cursor,
      endSec: SECONDS_IN_DAY,
      durationSec: SECONDS_IN_DAY - cursor,
    });
  }

  return gaps;
};

/**
 * Helper to inspect all currently free gaps in a day (treating all active items as occupied).
 */
export const computeFreeGapsForDay = (
  existingDayItems: ReadonlyArray<
    Pick<
      WeeklyScheduleItem,
      | 'id'
      | 'start_time'
      | 'sequence_order'
      | 'duration_seconds'
      | 'is_active'
      | 'created_at'
    >
  >,
  minStartSec = 0
): FreeGap[] => {
  const occupied = computeOccupiedIntervals(existingDayItems);
  return computeFreeGapsFromOccupied(occupied, minStartSec);
};

/**
 * First-Fit sequential packing of new tracks into empty gaps of a day.
 *
 * - Treats ALL currently active items in `existingDayItems` (both pinned AND unpinned)
 *   as occupied so newly uploaded tracks NEVER overwrite or silently move existing items.
 * - Places each new track in the earliest free gap large enough to hold its minute-rounded
 *   slot duration, advances that gap's cursor so subsequent tracks pack cleanly back-to-back,
 *   and jumps to the next free gap whenever the current gap doesn't have enough space left.
 * - Tracks that cannot fit in any remaining free gap are returned in `unplaced` with a clear
 *   Arabic reason (never dropped silently or overlapped).
 */
export const findAutoSlotsForNewTracks = (
  existingDayItems: ReadonlyArray<
    Pick<
      WeeklyScheduleItem,
      | 'id'
      | 'start_time'
      | 'sequence_order'
      | 'duration_seconds'
      | 'is_active'
      | 'created_at'
    >
  >,
  newTracks: ReadonlyArray<AutoTrackInput>,
  options?: FindAutoSlotsOptions
): FindAutoSlotsResult => {
  const minStartSec = options?.minStartSec ?? 0;
  const occupied = computeOccupiedIntervals(existingDayItems);
  const initialFreeGaps = computeFreeGapsFromOccupied(occupied, minStartSec);

  // Clone gaps for mutable First-Fit allocation
  const workingGaps: FreeGap[] = initialFreeGaps.map((g) => ({ ...g }));

  const placed: PlacedAutoTrack[] = [];
  const unplaced: UnplacedAutoTrack[] = [];

  for (const track of newTracks) {
    const slotDurationSec = computeEffectiveSlotSeconds(track.durationSeconds);

    if (slotDurationSec > SECONDS_IN_DAY) {
      unplaced.push({
        ...track,
        slotDurationSec,
        reason: 'مدة الملف تتجاوز ٢٤ ساعة ولا يمكن جدولتها في يوم واحد.',
      });
      continue;
    }

    const gapIndex = workingGaps.findIndex(
      (gap) => gap.durationSec >= slotDurationSec
    );

    if (gapIndex === -1) {
      unplaced.push({
        ...track,
        slotDurationSec,
        reason:
          'لا توجد فترة فارغة متصلة كافية في هذا اليوم تتسع لمدة هذا الملف.',
      });
      continue;
    }

    const chosenGap = workingGaps[gapIndex];
    const startSec = chosenGap.startSec;
    const endSec = startSec + slotDurationSec;

    placed.push({
      ...track,
      startSec,
      endSec,
      slotDurationSec,
      startTime: formatSecondsToHHMM(startSec),
      endTime: formatEndSecondsToHHMM(endSec),
      sequenceOrder: 1,
    });

    // Advance cursor inside the chosen gap
    chosenGap.startSec = endSec;
    chosenGap.durationSec = chosenGap.endSec - chosenGap.startSec;
    if (chosenGap.durationSec <= 0) {
      workingGaps.splice(gapIndex, 1);
    }
  }

  const remainingFreeSeconds = workingGaps.reduce(
    (sum, gap) => sum + gap.durationSec,
    0
  );

  return {
    placed,
    unplaced,
    initialFreeGaps,
    remainingFreeGaps: workingGaps,
    remainingFreeSeconds,
  };
};

/**
 * Rebalances all active UNPINNED items in a single day around strictly locked PINNED items.
 *
 * - All active `is_pinned = true` items stay strictly locked at their exact `start_time`.
 * - All active `is_pinned = false` items (preserving their existing chronological /
 *   `sequence_order` order) are packed sequentially back-to-back into the free gaps
 *   around the pinned items.
 * - Inactive (`is_active = false`) items are left completely untouched.
 * - Any unpinned item that cannot fit into any free gap is returned in `unplaced`
 *   (never overlaps a pinned item or gets dropped).
 */
export const rebalanceUnpinnedItemsInDay = (
  dayItems: ReadonlyArray<ScheduleSlotSourceItem>
): RebalanceDayResult => {
  const activePinned = dayItems.filter(
    (item) => item.is_active && Boolean(item.is_pinned)
  );
  const activeUnpinned = sortByScheduleOrder(
    dayItems.filter((item) => item.is_active && !item.is_pinned)
  );
  const inactiveCount = dayItems.filter((item) => !item.is_active).length;

  const occupiedByPinned = computeOccupiedIntervals(activePinned);
  const workingGaps: FreeGap[] = computeFreeGapsFromOccupied(
    occupiedByPinned,
    0
  );

  const updates: RebalancedItemUpdate[] = [];
  const unplaced: RebalanceUnplacedItem[] = [];

  for (const item of activeUnpinned) {
    const slotDurationSec = computeEffectiveSlotSeconds(item.duration_seconds);
    const gapIndex = workingGaps.findIndex(
      (gap) => gap.durationSec >= slotDurationSec
    );

    if (gapIndex === -1) {
      unplaced.push({
        id: item.id,
        title: item.title,
        oldStartTime: item.start_time,
        durationSeconds: item.duration_seconds,
        reason:
          'لا توجد فترة فارغة متصلة بين الفقرات المثبّتة تتسع لمدة هذه الفقرة.',
      });
      continue;
    }

    const chosenGap = workingGaps[gapIndex];
    const startSec = chosenGap.startSec;
    const endSec = startSec + slotDurationSec;
    const newStartTime = formatSecondsToHHMM(startSec);
    const newSequenceOrder = 1;

    updates.push({
      id: item.id,
      title: item.title,
      oldStartTime: item.start_time,
      newStartTime,
      oldSequenceOrder: item.sequence_order,
      newSequenceOrder,
      endTime: formatEndSecondsToHHMM(endSec),
      durationSeconds: item.duration_seconds,
      changed:
        item.start_time !== newStartTime ||
        item.sequence_order !== newSequenceOrder,
    });

    chosenGap.startSec = endSec;
    chosenGap.durationSec = chosenGap.endSec - chosenGap.startSec;
    if (chosenGap.durationSec <= 0) {
      workingGaps.splice(gapIndex, 1);
    }
  }

  const changedCount = updates.filter((u) => u.changed).length;
  const remainingFreeSeconds = workingGaps.reduce(
    (sum, gap) => sum + gap.durationSec,
    0
  );

  return {
    updates,
    unplaced,
    pinnedCount: activePinned.length,
    inactiveCount,
    changedCount,
    remainingFreeSeconds,
  };
};
