import React, { useRef, useState } from 'react';
import { Minus, Play, Plus, Square, Volume2, VolumeX } from 'lucide-react';
import { toArabicDigits } from '@/lib/cairoSchedule';
import { playRotaryDetentTick } from '@/lib/soundEffects';

interface VisualRotaryKnobProps {
  angleDeg: number;
  label: string;
}

const VisualRotaryKnob: React.FC<VisualRotaryKnobProps> = ({
  angleDeg,
  label,
}) => (
  <div
    aria-hidden="true"
    className="hidden flex-col items-center gap-1.5 md:flex"
  >
    <div className="relative flex h-16 w-16 items-center justify-center rounded-full border-2 border-brass-600/85 p-1 shadow-knob">
      <div className="absolute inset-0 rounded-full brass-plate opacity-85" />
      <div
        className="relative z-10 flex h-full w-full items-center justify-center rounded-full border border-brass-900 rotary-knob-body transition-transform duration-300 ease-out motion-safe-transition"
        style={{ transform: `rotate(${angleDeg}deg)` }}
      >
        <span className="absolute top-1 h-3.5 w-1 rounded-full brass-plate shadow-[0_0_4px_rgba(255,191,70,0.65)]" />
        <span className="h-6 w-6 rounded-full border border-brass-700/70 bg-gradient-to-br from-mahogany-700 to-mahogany-950 shadow-inner" />
      </div>
    </div>
    <span className="font-kufi text-[11px] font-semibold text-brass-300/80">
      {label}
    </span>
  </div>
);

interface MainRadioControlsProps {
  isPoweredOn: boolean;
  volume: number;
  dialAngleDeg?: number;
  onTogglePower: () => void;
  onChangeVolume: (next: number) => void;
}

/**
 * Single-stream, elder-friendly main radio control deck:
 * 1) One giant antique-brass Play / Stop button ("يفتح الراديو يسمع على طول")
 * 2) Clear volume bar with large + and - brass buttons
 * 3) Decorative vintage bakelite & brass knobs on desktop
 */
export const MainRadioControls: React.FC<MainRadioControlsProps> = ({
  isPoweredOn,
  volume,
  dialAngleDeg = 0,
  onTogglePower,
  onChangeVolume,
}) => {
  const volumePercent = Math.round(volume * 100);
  const volumeAngleDeg = -135 + volume * 270;
  const trackRef = useRef<HTMLDivElement | null>(null);
  const lastAudibleVolumeRef = useRef<number>(volume > 0 ? volume : 0.85);
  const [isDragging, setIsDragging] = useState(false);

  if (volume > 0.02) {
    lastAudibleVolumeRef.current = volume;
  }

  const updateVolumeFromClientX = (clientX: number) => {
    const track = trackRef.current;
    if (!track) return;
    const rect = track.getBoundingClientRect();
    if (rect.width <= 0) return;

    const isRtl = window.getComputedStyle(track).direction === 'rtl';
    const rawRatio = (clientX - rect.left) / rect.width;
    const ratio = isRtl ? 1 - rawRatio : rawRatio;
    const clamped = Math.max(0, Math.min(1, ratio));
    const snapped = Math.round(clamped * 20) / 20;
    if (snapped !== volume) {
      onChangeVolume(snapped);
    }
  };

  const adjustVolume = (delta: number) => {
    const next = Math.max(0, Math.min(1, Number((volume + delta).toFixed(2))));
    if (next !== volume) {
      playRotaryDetentTick(next);
      onChangeVolume(next);
    }
  };

  const handleToggleMute = () => {
    if (volume > 0) {
      lastAudibleVolumeRef.current = volume;
      playRotaryDetentTick(0);
      onChangeVolume(0);
    } else {
      const restored = lastAudibleVolumeRef.current > 0.05 ? lastAudibleVolumeRef.current : 0.85;
      playRotaryDetentTick(restored);
      onChangeVolume(restored);
    }
  };

  const handleTrackPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDragging(true);
    updateVolumeFromClientX(e.clientX);
  };

  const handleTrackPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    updateVolumeFromClientX(e.clientX);
  };

  const handleTrackPointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setIsDragging(false);
    playRotaryDetentTick(volume);
  };

  const handleSliderKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault();
      adjustVolume(-0.05);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault();
      adjustVolume(0.05);
    } else if (e.key === 'Home') {
      e.preventDefault();
      onChangeVolume(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      onChangeVolume(1);
    }
  };

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-center justify-between gap-4">
        <VisualRotaryKnob angleDeg={dialAngleDeg} label="ضبط الموجة" />

        {/* Giant Effortless Brass Play / Stop Button */}
        <button
          type="button"
          onClick={onTogglePower}
          aria-pressed={isPoweredOn}
          aria-label={isPoweredOn ? 'إيقاف الصوت' : 'تشغيل الراديو'}
          className={`flex min-h-[56px] flex-1 cursor-pointer items-center justify-center gap-3 rounded-2xl border-2 px-6 py-2.5 font-kufi text-lg font-bold shadow-[0_12px_26px_rgba(0,0,0,0.82)] transition-all duration-150 hover:scale-[1.01] active:scale-[0.99] motion-safe-transition sm:min-h-[60px] sm:text-xl ${
            isPoweredOn
              ? 'border-red-400/90 bg-gradient-to-b from-red-700 to-red-950 text-dial-cream shadow-[0_0_26px_rgba(220,38,38,0.45)]'
              : 'border-brass-200 brass-plate text-mahogany-950 shadow-[0_0_26px_rgba(255,191,70,0.34)]'
          }`}
        >
          {isPoweredOn ? (
            <>
              <Square
                aria-hidden="true"
                className="h-6 w-6 fill-current"
                strokeWidth={2}
              />
              <span>إيقاف الصوت</span>
            </>
          ) : (
            <>
              <Play
                aria-hidden="true"
                className="h-6 w-6 fill-current"
                strokeWidth={2}
              />
              <span>تشغيل الراديو</span>
            </>
          )}
        </button>

        <VisualRotaryKnob angleDeg={volumeAngleDeg} label="مستوى الصوت" />
      </div>

      {/* Smooth Touch-Swipe Brass Volume Bar (Zero Native Range Sliders) */}
      <div className="flex items-center gap-2.5 rounded-xl border border-brass-700/65 bg-mahogany-950/85 px-3 py-2.5 shadow-inner sm:gap-3 sm:px-4">
        <button
          type="button"
          onClick={() => adjustVolume(-0.1)}
          aria-label="خفض الصوت"
          className="inline-flex h-[42px] w-[42px] shrink-0 cursor-pointer items-center justify-center rounded-xl border border-brass-700/80 bg-mahogany-800 text-brass-200 shadow-sm transition-colors hover:bg-mahogany-700 active:scale-95"
        >
          <Minus aria-hidden="true" className="h-5 w-5" />
        </button>

        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <div className="flex items-center justify-between font-kufi text-xs font-semibold text-brass-200">
            <button
              type="button"
              onClick={handleToggleMute}
              aria-label={volume === 0 ? 'إلغاء كتم الصوت' : 'كتم الصوت'}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-md px-1 py-0.5 transition-colors hover:bg-mahogany-800/70 active:scale-95"
            >
              {volume === 0 ? (
                <VolumeX aria-hidden="true" className="h-4 w-4 text-brass-400" />
              ) : (
                <Volume2 aria-hidden="true" className="h-4 w-4 text-brass-400" />
              )}
              <span>مستوى الصوت</span>
            </button>
            <span className="tabular-nums text-dial-cream">
              {toArabicDigits(volumePercent)}٪
            </span>
          </div>

          <div
            ref={trackRef}
            role="slider"
            tabIndex={0}
            aria-label="شريط التحكم في مستوى الصوت"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={volumePercent}
            onPointerDown={handleTrackPointerDown}
            onPointerMove={handleTrackPointerMove}
            onPointerUp={handleTrackPointerEnd}
            onPointerCancel={handleTrackPointerEnd}
            onKeyDown={handleSliderKeyDown}
            className="relative flex h-6 w-full cursor-pointer touch-none select-none items-center focus:outline-none focus-visible:ring-2 focus-visible:ring-brass-400/70 focus-visible:ring-offset-1 focus-visible:ring-offset-mahogany-950"
          >
            <div className="relative h-2.5 w-full overflow-hidden rounded-full border border-brass-800/70 bg-mahogany-800/95 shadow-inner">
              <div
                className={`absolute inset-y-0 start-0 rounded-full bg-gradient-to-l from-amber-300 via-[#D4AF37] to-amber-600 shadow-[0_0_10px_rgba(212,175,55,0.45)] ${
                  isDragging ? '' : 'transition-[width] duration-150 ease-out'
                }`}
                style={{ width: `${volumePercent}%` }}
              />
            </div>

            <span
              aria-hidden="true"
              className={`pointer-events-none absolute top-1/2 h-5 w-5 -translate-y-1/2 -translate-x-1/2 rtl:translate-x-1/2 rounded-full border-2 border-amber-100 bg-gradient-to-br from-amber-200 via-[#D4AF37] to-amber-700 shadow-[0_2px_8px_rgba(0,0,0,0.85),0_0_10px_rgba(255,191,70,0.45)] ${
                isDragging ? 'scale-110' : 'transition-[inset-inline-start,transform] duration-150 ease-out'
              }`}
              style={{
                insetInlineStart: `clamp(10px, ${volumePercent}%, calc(100% - 10px))`,
              }}
            />
          </div>
        </div>

        <button
          type="button"
          onClick={() => adjustVolume(0.1)}
          aria-label="رفع الصوت"
          className="inline-flex h-[42px] w-[42px] shrink-0 cursor-pointer items-center justify-center rounded-xl border border-brass-700/80 bg-mahogany-800 text-brass-200 shadow-sm transition-colors hover:bg-mahogany-700 active:scale-95"
        >
          <Plus aria-hidden="true" className="h-5 w-5" />
        </button>
      </div>
    </div>
  );
};
