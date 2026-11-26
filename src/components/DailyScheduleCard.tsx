import React from 'react';
import { CalendarClock, Radio } from 'lucide-react';
import { BrassCornerProtector } from '@/components/BrassHardware';
import {
  buildDailyTimeline,
  formatSecondsToArabicTime,
  toArabicDigits,
} from '@/lib/cairoSchedule';
import type { DailyScheduleItem, UpcomingPrayerInfo } from '@/types/radio';

interface DailyScheduleCardProps {
  schedule: DailyScheduleItem[];
  activeScheduleItemId: string | null;
  nextPrayer: UpcomingPrayerInfo | null;
}

/**
 * Classic antique-brass and parchment schedule board displaying the church's
 * daily prayer times (Egypt time), highlighting whichever prayer is currently on air.
 */
export const DailyScheduleCard: React.FC<DailyScheduleCardProps> = ({
  schedule,
  activeScheduleItemId,
  nextPrayer,
}) => {
  const timelineWindows = buildDailyTimeline(schedule);

  return (
    <section
      aria-label="مواعيد الصلوات اليومية"
      className="relative z-0 overflow-hidden rounded-[24px] border-2 border-brass-700/85 mahogany-cabinet px-4 py-6 shadow-cabinet sm:p-6"
    >
      <BrassCornerProtector corner="top-right" />
      <BrassCornerProtector corner="top-left" />
      <BrassCornerProtector corner="bottom-right" />
      <BrassCornerProtector corner="bottom-left" />

      <div className="relative z-10 px-3 sm:px-4">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-brass-700/45 pb-3">
          <div className="flex items-start gap-2.5 sm:items-center">
            <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-brass-600/80 bg-mahogany-950/90 text-brass-300 shadow-inner sm:mt-0">
              <CalendarClock aria-hidden="true" className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="font-calligraphy text-xl font-bold text-dial-cream sm:text-2xl">
                مواعيد الصلوات اليومية
              </h2>
              <p className="mt-0.5 font-body text-xs leading-relaxed text-brass-200/85 sm:text-sm">
                الصلوات والتسابيح اليومية بتوقيت مصر — وتعمل الملفات المضافة تلقائياً بين مواعيد الصلوات
              </p>
            </div>
          </div>
        </div>

        {timelineWindows.length === 0 ? (
          <p className="rounded-xl border border-brass-700/40 bg-mahogany-950/70 px-4 py-5 text-center font-body text-sm text-brass-200/80 sm:text-base">
            لم يتم تفعيل مواعيد صلوات بعد.
          </p>
        ) : (
          <ol className="space-y-2.5">
            {timelineWindows.map((win) => {
              const { item } = win;
              const isCurrent = item.id === activeScheduleItemId;
              const isNext = !isCurrent && nextPrayer?.item.id === item.id;
              const formattedTime = formatSecondsToArabicTime(win.startSeconds);

              return (
                <li
                  key={item.id}
                  data-schedule-active={isCurrent ? 'true' : 'false'}
                  className={`flex flex-col gap-2 rounded-xl border px-3.5 py-3 transition-all sm:flex-row sm:items-center sm:justify-between sm:gap-3 sm:px-4 ${
                    isCurrent
                      ? 'border-brass-200 bg-gradient-to-l from-[#fff3d1]/95 via-[#ffe6a8]/95 to-[#f5d07a]/95 text-mahogany-950 shadow-[0_0_22px_rgba(255,191,70,0.32)]'
                      : isNext
                        ? 'border-brass-500/75 bg-mahogany-900/95 text-dial-cream'
                        : 'border-brass-700/50 bg-mahogany-950/75 text-dial-cream/90'
                  }`}
                >
                  <div className="flex min-w-0 flex-1 items-start gap-3 sm:items-center">
                    <span
                      className={`inline-flex min-w-[74px] shrink-0 items-center justify-center rounded-lg border px-2.5 py-1 font-kufi text-xs font-bold tabular-nums sm:min-w-[82px] sm:text-sm ${
                        isCurrent
                          ? 'border-mahogany-900/40 bg-mahogany-950 text-dial-glow'
                          : 'border-brass-700/75 bg-mahogany-900 text-brass-200'
                      }`}
                    >
                      {formattedTime}
                    </span>

                    <div className="min-w-0 flex-1">
                      <p
                        className={`break-words font-body text-base font-bold leading-snug sm:text-lg ${
                          isCurrent ? 'text-mahogany-950' : 'text-dial-cream'
                        }`}
                      >
                        {item.title}
                      </p>
                      {item.sequence_order > 1 && (
                        <p
                          className={`mt-0.5 font-kufi text-[11px] font-medium ${
                            isCurrent
                              ? 'text-mahogany-800'
                              : 'text-brass-300/75'
                          }`}
                        >
                          متابعة تلقائية (الجزء {toArabicDigits(item.sequence_order)})
                        </p>
                      )}
                    </div>
                  </div>

                  {(isCurrent || isNext) && (
                    <div className="flex shrink-0 justify-end sm:justify-start">
                      {isCurrent && (
                        <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-mahogany-950/40 bg-mahogany-950 px-3 py-1 font-kufi text-[11px] font-bold text-dial-glow shadow-sm sm:text-xs">
                          <Radio aria-hidden="true" className="h-3.5 w-3.5" />
                          <span>شغال دلوقتي</span>
                        </span>
                      )}

                      {isNext && (
                        <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full border border-brass-500/70 bg-mahogany-950/90 px-2.5 py-1 font-kufi text-[11px] font-semibold text-brass-200">
                          الجاي بعد شوية
                        </span>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </section>
  );
};
