import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import { build } from 'esbuild';

const rootDir = path.resolve(import.meta.dirname, '..');

/**
 * Compiles `src/lib/autoScheduleDistributor.ts` in-memory via esbuild (already installed by Vite)
 * so tests execute the real TypeScript module directly with zero extra dependencies.
 */
async function loadDistributor() {
  const result = await build({
    entryPoints: [path.join(rootDir, 'src/lib/autoScheduleDistributor.ts')],
    bundle: true,
    format: 'esm',
    platform: 'node',
    write: false,
    alias: {
      '@': path.join(rootDir, 'src'),
    },
  });

  const code = result.outputFiles[0].text;
  const dataUrl = `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`;
  return import(dataUrl);
}

const dist = await loadDistributor();

const makeItem = (overrides) => ({
  id: overrides.id ?? 'item-1',
  title: overrides.title ?? 'فقرة',
  start_time: overrides.start_time ?? '06:00',
  sequence_order: overrides.sequence_order ?? 1,
  duration_seconds: overrides.duration_seconds ?? 1800,
  is_active: overrides.is_active ?? true,
  is_pinned: overrides.is_pinned ?? false,
  created_at: overrides.created_at ?? '2026-12-28T00:00:00.000Z',
});

const assertNoOverlaps = (intervals) => {
  const sorted = [...intervals].sort((a, b) => a.startSec - b.startSec);
  for (let i = 1; i < sorted.length; i += 1) {
    assert.ok(
      sorted[i].startSec >= sorted[i - 1].endSec,
      `Overlap detected: [${sorted[i - 1].startSec}, ${sorted[i - 1].endSec}] overlaps [${sorted[i].startSec}, ${sorted[i].endSec}]`
    );
  }
};

test('computeEffectiveSlotSeconds rounds partial seconds up to full minutes with 60s minimum', () => {
  assert.equal(dist.computeEffectiveSlotSeconds(0), 60);
  assert.equal(dist.computeEffectiveSlotSeconds(-15), 60);
  assert.equal(dist.computeEffectiveSlotSeconds(Number.NaN), 60);
  assert.equal(dist.computeEffectiveSlotSeconds(1), 60);
  assert.equal(dist.computeEffectiveSlotSeconds(60), 60);
  assert.equal(dist.computeEffectiveSlotSeconds(61), 120);
  assert.equal(dist.computeEffectiveSlotSeconds(601), 660);
  assert.equal(dist.computeEffectiveSlotSeconds(1800), 1800);
});

test('empty day: single and multiple tracks pack back-to-back from 00:00 with zero partial-second overlap', () => {
  const res = dist.findAutoSlotsForNewTracks(
    [],
    [
      { id: 't1', title: 'تسبحة', durationSeconds: 605 }, // 10m5s -> 11m (00:00..00:11)
      { id: 't2', title: 'عظة', durationSeconds: 1200 }, // 20m -> 00:11..00:31
      { id: 't3', title: 'ترنيمة', durationSeconds: 0 }, // fallback 1m -> 00:31..00:32
    ]
  );

  assert.equal(res.unplaced.length, 0);
  assert.equal(res.placed.length, 3);
  assert.equal(res.placed[0].startTime, '00:00');
  assert.equal(res.placed[0].endTime, '00:11');
  assert.equal(res.placed[1].startTime, '00:11');
  assert.equal(res.placed[1].endTime, '00:31');
  assert.equal(res.placed[2].startTime, '00:31');
  assert.equal(res.placed[2].endTime, '00:32');
  assertNoOverlaps(res.placed);
});

test('pinned items at 01:00 / 06:00 / 12:00 / 18:00: uploading 1 track fits before 01:00', () => {
  const pinnedDay = [
    makeItem({ id: 'p1', title: 'نصف الليل', start_time: '01:00', duration_seconds: 1800, is_pinned: true }),
    makeItem({ id: 'p2', title: 'باكر', start_time: '06:00', duration_seconds: 3600, is_pinned: true }),
    makeItem({ id: 'p3', title: 'السادسة', start_time: '12:00', duration_seconds: 1800, is_pinned: true }),
    makeItem({ id: 'p4', title: 'الغروب', start_time: '18:00', duration_seconds: 1800, is_pinned: true }),
  ];

  const res = dist.findAutoSlotsForNewTracks(pinnedDay, [
    { id: 'new1', title: 'ترانيم مختارة', durationSeconds: 2400 }, // 40m
  ]);

  assert.equal(res.unplaced.length, 0);
  assert.equal(res.placed.length, 1);
  assert.equal(res.placed[0].startTime, '00:00');
  assert.equal(res.placed[0].endTime, '00:40');
  assert.equal(res.placed[0].sequenceOrder, 1);
});

test('batch uploading 6 tracks spanning across multiple pinned items with zero overlap', () => {
  const pinnedDay = [
    makeItem({ id: 'p1', title: 'صلاة 1', start_time: '01:00', duration_seconds: 1800, is_pinned: true }), // 01:00..01:30
    makeItem({ id: 'p2', title: 'صلاة 2', start_time: '03:00', duration_seconds: 1800, is_pinned: true }), // 03:00..03:30
    makeItem({ id: 'p3', title: 'صلاة 3', start_time: '06:00', duration_seconds: 3600, is_pinned: true }), // 06:00..07:00
    makeItem({ id: 'p4', title: 'صلاة 4', start_time: '12:00', duration_seconds: 1800, is_pinned: true }), // 12:00..12:30
    makeItem({ id: 'p5', title: 'صلاة 5', start_time: '18:00', duration_seconds: 1800, is_pinned: true }), // 18:00..18:30
  ];

  const batch = [
    { id: 'b1', title: 'ملف 1', durationSeconds: 2400 }, // 40m -> 00:00..00:40 (gap 0: 20m left)
    { id: 'b2', title: 'ملف 2', durationSeconds: 2400 }, // 40m -> doesn't fit 20m -> jumps to 01:30..02:10
    { id: 'b3', title: 'ملف 3', durationSeconds: 2400 }, // 40m -> 02:10..02:50 (gap 1: 10m left)
    { id: 'b4', title: 'ملف 4', durationSeconds: 3600 }, // 60m -> doesn't fit 20m or 10m -> jumps to 03:30..04:30
    { id: 'b5', title: 'ملف 5', durationSeconds: 6000 }, // 100m -> doesn't fit remaining 90m in 04:30..06:00 -> jumps to 07:00..08:40
    { id: 'b6', title: 'ملف 6', durationSeconds: 900 },  // 15m -> First-Fit uses remaining 20m in gap 0: 00:40..00:55!
  ];

  const res = dist.findAutoSlotsForNewTracks(pinnedDay, batch);

  assert.equal(res.unplaced.length, 0);
  assert.equal(res.placed.length, 6);
  assert.equal(res.placed[0].startTime, '00:00');
  assert.equal(res.placed[1].startTime, '01:30');
  assert.equal(res.placed[2].startTime, '02:10');
  assert.equal(res.placed[3].startTime, '03:30');
  assert.equal(res.placed[4].startTime, '07:00');
  assert.equal(res.placed[5].startTime, '00:40');

  // Verify zero overlap across all pinned + newly placed slots
  const pinnedOccupied = dist.computeOccupiedIntervals(pinnedDay);
  assertNoOverlaps([...pinnedOccupied, ...res.placed]);
});

test('track too long for a small gap jumps to the next gap without overwriting existing unpinned items', () => {
  const existingDay = [
    makeItem({ id: 'u1', title: 'موجود غير مثبت', start_time: '00:30', duration_seconds: 1800, is_pinned: false }), // 00:30..01:00
    makeItem({ id: 'p1', title: 'مثبت', start_time: '01:20', duration_seconds: 1200, is_pinned: true }),            // 01:20..01:40
  ];

  // Free gaps: [00:00..00:30] (30m), [01:00..01:20] (20m), [01:40..24:00]
  const res = dist.findAutoSlotsForNewTracks(existingDay, [
    { id: 'long1', title: 'قداس طويل', durationSeconds: 2700 }, // 45m -> jumps past 30m and 20m gaps to 01:40
  ]);

  assert.equal(res.unplaced.length, 0);
  assert.equal(res.placed[0].startTime, '01:40');
  assert.equal(res.placed[0].endTime, '02:25');
});

test('full day returns unplaced tracks cleanly with Arabic reason and zero overlap', () => {
  const fullDay = [
    makeItem({ id: 'f1', title: 'النصف الأول', start_time: '00:00', duration_seconds: 43_200, is_pinned: true }), // 12h
    makeItem({ id: 'f2', title: 'النصف الثاني', start_time: '12:00', duration_seconds: 43_200, is_pinned: true }), // 12h
  ];

  const res = dist.findAutoSlotsForNewTracks(fullDay, [
    { id: 'overflow', title: 'ملف إضافي', durationSeconds: 600 },
  ]);

  assert.equal(res.placed.length, 0);
  assert.equal(res.unplaced.length, 1);
  assert.equal(res.unplaced[0].id, 'overflow');
  assert.ok(res.unplaced[0].reason.length > 0);
  assert.equal(res.remainingFreeSeconds, 0);
});

test('same start_time chained items occupy full combined duration and inactive items are ignored', () => {
  const day = [
    makeItem({ id: 'c1', title: 'الأولى', start_time: '00:00', sequence_order: 1, duration_seconds: 900, is_active: true }),  // 15m
    makeItem({ id: 'c2', title: 'الثانية', start_time: '00:00', sequence_order: 2, duration_seconds: 1200, is_active: true }), // 20m -> combined 00:00..00:35
    makeItem({ id: 'inactive', title: 'موقوفة', start_time: '00:35', sequence_order: 1, duration_seconds: 3600, is_active: false }),
  ];

  const res = dist.findAutoSlotsForNewTracks(day, [
    { id: 'next', title: 'جديدة', durationSeconds: 600 },
  ]);

  assert.equal(res.placed.length, 1);
  assert.equal(res.placed[0].startTime, '00:35');
  assert.equal(res.placed[0].endTime, '00:45');
});

test('rebalanceUnpinnedItemsInDay strictly locks pinned items, repacks unpinned items cleanly, and ignores inactive items', () => {
  const dayItems = [
    makeItem({ id: 'pin-1', title: 'باكر مثبت', start_time: '01:00', duration_seconds: 1800, is_pinned: true }),   // 01:00..01:30
    makeItem({ id: 'pin-2', title: 'قداس مثبت', start_time: '06:00', duration_seconds: 3600, is_pinned: true }),   // 06:00..07:00
    makeItem({ id: 'pin-3', title: 'السادسة مثبت', start_time: '12:00', duration_seconds: 1800, is_pinned: true }), // 12:00..12:30
    makeItem({ id: 'pin-4', title: 'الغروب مثبت', start_time: '18:00', duration_seconds: 1800, is_pinned: true }),  // 18:00..18:30
    // Unpinned items currently scattered / overlapping with pinned items!
    makeItem({ id: 'u1', title: 'عظة 1', start_time: '01:10', duration_seconds: 2400, is_pinned: false }), // 40m -> moves to 00:00..00:40
    makeItem({ id: 'u2', title: 'عظة 2', start_time: '06:15', duration_seconds: 2400, is_pinned: false }), // 40m -> doesn't fit 20m -> moves to 01:30..02:10
    makeItem({ id: 'u3', title: 'ترنيمة قصيرة', start_time: '12:05', duration_seconds: 900, is_pinned: false }), // 15m -> fits remaining 20m at 00:40..00:55
    makeItem({ id: 'off-1', title: 'موقوفة', start_time: '00:00', duration_seconds: 3600, is_active: false, is_pinned: false }),
  ];

  const res = dist.rebalanceUnpinnedItemsInDay(dayItems);

  assert.equal(res.pinnedCount, 4);
  assert.equal(res.inactiveCount, 1);
  assert.equal(res.unplaced.length, 0);
  assert.equal(res.updates.length, 3);

  // Pinned and inactive items must NEVER appear in updates
  const updatedIds = new Set(res.updates.map((u) => u.id));
  assert.equal(updatedIds.has('pin-1'), false);
  assert.equal(updatedIds.has('pin-2'), false);
  assert.equal(updatedIds.has('pin-3'), false);
  assert.equal(updatedIds.has('pin-4'), false);
  assert.equal(updatedIds.has('off-1'), false);

  const byId = new Map(res.updates.map((u) => [u.id, u]));
  assert.equal(byId.get('u1').newStartTime, '00:00');
  assert.equal(byId.get('u2').newStartTime, '01:30');
  assert.equal(byId.get('u3').newStartTime, '00:40');

  // Verify zero overlaps between locked pinned items and newly rebalanced unpinned items
  const finalSchedule = dayItems.map((item) => {
    const upd = byId.get(item.id);
    return upd
      ? { ...item, start_time: upd.newStartTime, sequence_order: upd.newSequenceOrder }
      : item;
  });
  const finalIntervals = finalSchedule
    .filter((i) => i.is_active)
    .map((i) => {
      const [h, m] = i.start_time.split(':').map(Number);
      const startSec = h * 3600 + m * 60;
      return {
        id: i.id,
        startSec,
        endSec: startSec + dist.computeEffectiveSlotSeconds(i.duration_seconds),
      };
    });
  assertNoOverlaps(finalIntervals);
});

test('rebalanceUnpinnedItemsInDay reports unplaced when pinned items leave no gap large enough', () => {
  const pinnedEveryTwoHours = [];
  for (let h = 0; h < 24; h += 2) {
    pinnedEveryTwoHours.push(
      makeItem({
        id: `p-${h}`,
        title: `مثبت ${h}`,
        start_time: `${String(h).padStart(2, '0')}:00`,
        duration_seconds: 3600, // 1 hour pinned, leaving only 1 hour gaps everywhere
        is_pinned: true,
      })
    );
  }
  const dayItems = [
    ...pinnedEveryTwoHours,
    makeItem({ id: 'too-long', title: 'قداس ساعتين', start_time: '05:00', duration_seconds: 5400, is_pinned: false }), // 90m > 60m max gap
  ];

  const res = dist.rebalanceUnpinnedItemsInDay(dayItems);
  assert.equal(res.pinnedCount, 12);
  assert.equal(res.updates.length, 0);
  assert.equal(res.unplaced.length, 1);
  assert.equal(res.unplaced[0].id, 'too-long');
});

test('minStartSec option skips earlier gaps cleanly', () => {
  const res = dist.findAutoSlotsForNewTracks(
    [],
    [{ id: 'afternoon', title: 'عظة مسائية', durationSeconds: 1800 }],
    { minStartSec: 15 * 3600 + 30 } // 15:00:30 rounds up to 15:01
  );
  assert.equal(res.placed.length, 1);
  assert.equal(res.placed[0].startTime, '15:01');
  assert.equal(res.placed[0].endTime, '15:31');
});
