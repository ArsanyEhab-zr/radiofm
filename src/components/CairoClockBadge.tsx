import React, { useEffect, useState } from 'react';
import { Clock } from 'lucide-react';
import { getCairoTimeSnapshot } from '@/lib/cairoSchedule';
import type { CairoTimeSnapshot } from '@/types/radio';

/**
 * Self-contained 1-second Africa/Cairo clock badge.
 * Keeps the 1-second interval isolated so parent forms (login, schedule,
 * filler track uploads, and live broadcast inputs) never re-render every second.
 */
export const CairoClockBadge: React.FC = React.memo(() => {
  const [cairoTime, setCairoTime] = useState<CairoTimeSnapshot>(() =>
    getCairoTimeSnapshot()
  );

  useEffect(() => {
    const id = window.setInterval(() => {
      setCairoTime(getCairoTimeSnapshot());
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  return (
    <span className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-brass-700/80 bg-mahogany-900/90 px-3.5 py-2 font-kufi text-xs font-bold text-dial-glow tabular-nums">
      <Clock aria-hidden="true" className="h-4 w-4 text-brass-400" />
      <span>توقيت مصر:</span>
      <time
        dateTime={cairoTime.formatted24h}
        className="inline-flex items-baseline gap-1"
      >
        <span dir="ltr" className="inline-block">
          {cairoTime.formattedArabicDigits}
        </span>
        <span>{cairoTime.arabicPeriod}</span>
      </time>
    </span>
  );
});

CairoClockBadge.displayName = 'CairoClockBadge';
