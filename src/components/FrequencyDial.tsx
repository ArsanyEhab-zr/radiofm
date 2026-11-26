import React from 'react';
import { Clock, Radio, RefreshCw } from 'lucide-react';
import type {
  BroadcastMode,
  CairoTimeSnapshot,
  PlayerConnectionStatus,
  UpcomingPrayerInfo,
} from '@/types/radio';

interface FrequencyDialProps {
  isPoweredOn: boolean;
  cairoTime: CairoTimeSnapshot;
  broadcastMode: BroadcastMode;
  nowPlayingTitle: string;
  nextPrayer: UpcomingPrayerInfo | null;
  status: PlayerConnectionStatus;
  statusHeadline: string;
  onRetry: () => void;
}

const DIAL_TICKS = Array.from({ length: 29 }, (_, idx) => idx);
const DIAL_HOUR_MARKS = ['١٢ ص', '٦ ص', '١٢ م', '٦ م', '١٢ ص'];

export const FrequencyDial: React.FC<FrequencyDialProps> = ({
  isPoweredOn,
  cairoTime,
  broadcastMode,
  nowPlayingTitle,
  nextPrayer,
  status,
  statusHeadline,
  onRetry,
}) => {
  const isLiveNow = broadcastMode === 'live';

  // Position vintage crimson needle gently along the 24h Cairo day scale (10%..90%)
  const dayProgressPct = Math.min(
    90,
    Math.max(10, 10 + (cairoTime.secondsSinceMidnight / 86_400) * 80)
  );
  const needlePositionPct = isLiveNow ? 50 : dayProgressPct;

  const nowPlayingLabel = isLiveNow
    ? `بث مباشر الآن: ${nowPlayingTitle}`
    : broadcastMode === 'scheduled'
      ? `شغال دلوقتي: ${nowPlayingTitle}`
      : broadcastMode === 'filler'
        ? `شغال دلوقتي: ${nowPlayingTitle}`
        : 'لا توجد صلاة جارية الآن';

  const upNextLabel = nextPrayer
    ? `${broadcastMode === 'idle' ? 'في انتظار موعد' : 'الصلاة القادمة'}: ${nextPrayer.item.title} — ${nextPrayer.formattedStartTime}${
        nextPrayer.isTomorrow ? ' (غداً)' : ''
      }`
    : null;

  return (
    <section
      aria-label="شاشة الراديو المضيئة وساعة توقيت مصر"
      className="relative rounded-2xl border-2 border-brass-700/85 brass-plate p-1.5 shadow-[0_10px_22px_rgba(0,0,0,0.75),inset_0_1px_1px_rgba(255,248,220,0.7)]"
    >
      <div
        className={`relative overflow-hidden rounded-xl border border-mahogany-950 px-3 py-2 transition-colors duration-300 motion-safe-transition sm:px-4 sm:py-2.5 ${
          isPoweredOn || isLiveNow
            ? 'dial-screen-on text-dial-ink'
            : 'dial-screen-off text-dial-cream/80'
        }`}
      >
        {/* Curved Protective Glass Sheen */}
        <div aria-hidden="true" className="dial-glass-sheen absolute inset-0 z-[1]" />

        {/* Vintage Illuminated Cairo Clock Header Strip */}
        <div
          className={`relative z-10 mb-1.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-1 ${
            isPoweredOn || isLiveNow
              ? 'border-dial-ink/25 bg-mahogany-950/10'
              : 'border-brass-600/40 bg-black/35'
          }`}
        >
          <div className="inline-flex items-center gap-2">
            <Clock
              aria-hidden="true"
              className={`h-4 w-4 shrink-0 ${
                isPoweredOn || isLiveNow ? 'text-dial-needle' : 'text-dial-glow'
              }`}
              strokeWidth={2.2}
            />
            <span className="font-kufi text-xs font-bold sm:text-sm">
              توقيت مصر
            </span>
          </div>

          <time
            dateTime={cairoTime.formatted24h}
            aria-label={`الوقت الآن بتوقيت مصر ${cairoTime.formattedArabicClock}`}
            data-testid="cairo-live-clock"
            className={`inline-flex items-baseline gap-1.5 font-kufi text-base font-bold tracking-wider tabular-nums sm:text-lg ${
              isPoweredOn || isLiveNow
                ? 'text-mahogany-950'
                : 'text-dial-glow drop-shadow-[0_0_8px_rgba(255,191,70,0.45)]'
            }`}
          >
            <span dir="ltr" className="inline-block">
              {cairoTime.formattedArabicDigits}
            </span>
            <span>{cairoTime.arabicPeriod}</span>
          </time>
        </div>

        {/* Classic 24-Hour Illuminated Dial Ruler + Sliding Crimson Needle */}
        <div className="relative z-10 pb-1 pt-0">
          <div className="relative h-7 w-full">
            <div
              aria-hidden="true"
              className={`absolute inset-x-3 top-3.5 h-[2px] ${
                isPoweredOn || isLiveNow ? 'bg-dial-ink/45' : 'bg-brass-500/30'
              }`}
            />

            <div
              aria-hidden="true"
              className="absolute inset-x-3 top-1.5 flex items-end justify-between"
            >
              {DIAL_TICKS.map((tick) => {
                const isMajor = tick % 7 === 0;
                return (
                  <span
                    key={tick}
                    className={`block w-[1.5px] ${
                      isMajor ? 'h-3.5' : 'h-2 opacity-65'
                    } ${
                      isPoweredOn || isLiveNow
                        ? 'bg-dial-ink/80'
                        : 'bg-brass-400/45'
                    }`}
                  />
                );
              })}
            </div>

            {/* Sliding Crimson Needle */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute top-0 z-10 h-7 w-5 translate-x-1/2 transition-all duration-500 ease-out motion-safe-transition"
              style={{ right: `${needlePositionPct}%` }}
            >
              <div className="mx-auto h-1.5 w-3 rounded-t-sm brass-plate shadow-sm" />
              <div
                className={`mx-auto h-5 w-[3px] rounded-b-full ${
                  isPoweredOn || isLiveNow
                    ? 'bg-dial-needle shadow-[0_0_8px_rgba(185,28,28,0.85)]'
                    : 'bg-red-950/80'
                }`}
              />
            </div>
          </div>

          <div
            aria-hidden="true"
            className="mt-0.5 flex items-center justify-between px-1 font-kufi text-[10px] font-bold tabular-nums opacity-80 sm:text-xs"
          >
            {DIAL_HOUR_MARKS.map((mark, idx) => (
              <span key={`${mark}-${idx}`}>{mark}</span>
            ))}
          </div>
        </div>

        {/* Now Playing & Up Next Readout Strip */}
        <div
          className={`relative z-10 mt-1 flex flex-col gap-1 rounded-lg border px-3 py-1.5 sm:flex-row sm:items-center sm:justify-between ${
            isPoweredOn || isLiveNow
              ? 'border-dial-ink/30 bg-mahogany-950/10 text-dial-ink'
              : 'border-brass-700/40 bg-black/30 text-dial-cream/90'
          }`}
          aria-live="polite"
        >
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-start gap-2">
              <Radio
                aria-hidden="true"
                className={`mt-1 h-4 w-4 shrink-0 ${
                  isLiveNow
                    ? 'text-red-700'
                    : isPoweredOn
                      ? 'text-dial-needle'
                      : 'text-brass-400/80'
                }`}
                strokeWidth={2.2}
              />
              <p className="min-w-0 flex-1 break-words font-calligraphy text-lg font-bold leading-snug sm:text-xl">
                {nowPlayingLabel}
              </p>
            </div>

            {upNextLabel && (
              <p
                className={`font-kufi text-xs font-bold leading-relaxed sm:text-sm ${
                  isPoweredOn || isLiveNow
                    ? 'text-mahogany-900'
                    : 'text-dial-glow/95'
                }`}
              >
                {upNextLabel}
              </p>
            )}

            <p
              className={`font-body text-sm font-medium leading-relaxed sm:text-base ${
                isPoweredOn || isLiveNow
                  ? 'text-mahogany-950/90'
                  : 'text-brass-200/85'
              }`}
            >
              {statusHeadline}
            </p>
          </div>

          {status === 'error' && isPoweredOn && (
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex min-h-[44px] shrink-0 cursor-pointer items-center justify-center gap-2 rounded-lg border border-brass-900 brass-plate px-4 py-2 font-kufi text-xs font-bold text-mahogany-950 shadow-md transition-transform duration-150 hover:scale-[1.02] active:scale-[0.98]"
            >
              <RefreshCw aria-hidden="true" className="h-4 w-4" strokeWidth={2.2} />
              <span>إعادة الضبط</span>
            </button>
          )}
        </div>
      </div>
    </section>
  );
};
