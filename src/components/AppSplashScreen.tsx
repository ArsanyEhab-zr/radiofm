import React, { useEffect, useState } from 'react';
import { STATION_CONFIG } from '@/config/station';

interface AppSplashScreenProps {
  variant?: 'listener' | 'admin';
  onComplete?: () => void;
}

const SPLASH_HOLD_MS = 1050;
const SPLASH_FADE_MS = 450;

/**
 * Full-screen mahogany & antique-gold splash overlay shown briefly on app open.
 * Uses the transparent cut-out emblem over `#160c08` -> `#24140d` radial mahogany
 * with zero blocking box edges, then fades out cleanly and unmounts.
 */
export const AppSplashScreen: React.FC<AppSplashScreenProps> = ({
  variant = 'listener',
  onComplete,
}) => {
  const [isEntered, setIsEntered] = useState(false);
  const [isFading, setIsFading] = useState(false);
  const [isVisible, setIsVisible] = useState(true);

  useEffect(() => {
    const enterRaf = window.requestAnimationFrame(() => {
      setIsEntered(true);
    });
    const fadeTimer = window.setTimeout(() => {
      setIsFading(true);
    }, SPLASH_HOLD_MS);
    const hideTimer = window.setTimeout(() => {
      setIsVisible(false);
      onComplete?.();
    }, SPLASH_HOLD_MS + SPLASH_FADE_MS);

    return () => {
      window.cancelAnimationFrame(enterRaf);
      window.clearTimeout(fadeTimer);
      window.clearTimeout(hideTimer);
    };
  }, [onComplete]);

  if (!isVisible) return null;

  const isAdmin = variant === 'admin';
  const appTitle = isAdmin
    ? 'إدارة راديو المنجلية'
    : STATION_CONFIG.stationName;
  const appSubtitle = isAdmin
    ? 'غرفة الإذاعة والتحكم'
    : 'بث مباشر للقداسات والصلوات اليومية ٢٤ ساعة';

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={appTitle}
      className={`fixed inset-0 z-50 flex flex-col items-center justify-center overflow-hidden px-6 text-center transition-opacity duration-[450ms] ease-out motion-safe-transition ${
        isFading ? 'pointer-events-none opacity-0' : 'opacity-100'
      }`}
      style={{
        backgroundColor: '#160c08',
        backgroundImage:
          'radial-gradient(circle at 50% 42%, #2b170e 0%, #1d0f09 48%, #160c08 100%)',
      }}
    >
      {/* Warm golden halo behind transparent cut-out emblem */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 top-[42%] h-72 w-72 -translate-x-1/2 -translate-y-1/2 rounded-full opacity-80 blur-2xl sm:h-80 sm:w-80"
        style={{
          background:
            'radial-gradient(circle, rgba(212, 175, 55, 0.28) 0%, rgba(212, 175, 55, 0.08) 45%, rgba(22, 12, 8, 0) 75%)',
        }}
      />

      <div
        className={`relative z-10 flex flex-col items-center gap-4 transition-all duration-700 ease-out motion-safe-transition ${
          isEntered ? 'translate-y-0 scale-100 opacity-100' : 'translate-y-2 scale-95 opacity-80'
        }`}
      >
        <div className="relative flex h-44 w-44 items-center justify-center sm:h-52 sm:w-52">
          <img
            src="/logo-cutout.png"
            alt={`شعار ${appTitle}`}
            className="h-full w-full object-contain drop-shadow-[0_14px_28px_rgba(0,0,0,0.85)]"
          />
        </div>

        <div className="flex flex-col items-center gap-1.5">
          <h2 className="font-ruqaa text-2xl font-bold tracking-wide text-amber-100 drop-shadow-[0_3px_10px_rgba(0,0,0,0.9)] sm:text-3xl">
            {appTitle}
          </h2>

          {isAdmin && (
            <span className="mt-0.5 inline-flex items-center rounded-full border border-[#d9a441] bg-gradient-to-b from-[#b91c1c] to-[#6b0d0d] px-4 py-0.5 font-kufi text-xs font-black tracking-[0.2em] text-amber-50 shadow-[0_4px_14px_rgba(0,0,0,0.75)]">
              ADMIN
            </span>
          )}

          <p className="mt-1 font-kufi text-xs font-medium text-brass-300/90 sm:text-sm">
            {appSubtitle}
          </p>
        </div>

        <div
          aria-hidden="true"
          className="mt-2 h-0.5 w-24 rounded-full bg-gradient-to-r from-transparent via-[#D4AF37]/80 to-transparent"
        />
      </div>
    </div>
  );
};
