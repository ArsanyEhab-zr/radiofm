import React from 'react';

interface BrassScrewProps {
  rotationDeg?: number;
  className?: string;
}

export const BrassScrew: React.FC<BrassScrewProps> = ({
  rotationDeg = 35,
  className = '',
}) => (
  <span
    aria-hidden="true"
    className={`pointer-events-none inline-flex h-3.5 w-3.5 items-center justify-center rounded-full brass-plate shadow-[0_1px_2px_rgba(0,0,0,0.85),inset_0_1px_1px_rgba(255,248,220,0.6)] ${className}`}
  >
    <span
      className="block h-[1.5px] w-2.5 bg-mahogany-950/90 shadow-[0_0.5px_0_rgba(245,224,155,0.4)]"
      style={{ transform: `rotate(${rotationDeg}deg)` }}
    />
  </span>
);

interface BrassCornerProtectorProps {
  corner: 'top-right' | 'top-left' | 'bottom-right' | 'bottom-left';
}

export const BrassCornerProtector: React.FC<BrassCornerProtectorProps> = ({
  corner,
}) => {
  const positionClasses: Record<BrassCornerProtectorProps['corner'], string> = {
    'top-right': 'top-0 right-0 rounded-tr-[22px] border-b border-l',
    'top-left': 'top-0 left-0 rounded-tl-[22px] border-b border-r',
    'bottom-right': 'bottom-0 right-0 rounded-br-[22px] border-t border-l',
    'bottom-left': 'bottom-0 left-0 rounded-bl-[22px] border-t border-r',
  };

  const screwClasses: Record<BrassCornerProtectorProps['corner'], string> = {
    'top-right': 'top-1.5 right-1.5 sm:top-2 sm:right-2',
    'top-left': 'top-1.5 left-1.5 sm:top-2 sm:left-2',
    'bottom-right': 'bottom-1.5 right-1.5 sm:bottom-2 sm:right-2',
    'bottom-left': 'bottom-1.5 left-1.5 sm:bottom-2 sm:left-2',
  };

  const screwAngle: Record<BrassCornerProtectorProps['corner'], number> = {
    'top-right': 28,
    'top-left': -42,
    'bottom-right': 115,
    'bottom-left': -15,
  };

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none absolute z-0 h-6 w-6 brass-plate border-brass-900/80 opacity-95 shadow-[0_2px_6px_rgba(0,0,0,0.7)] sm:h-8 sm:w-8 ${positionClasses[corner]}`}
    >
      <BrassScrew
        rotationDeg={screwAngle[corner]}
        className={`absolute scale-75 sm:scale-90 ${screwClasses[corner]}`}
      />
    </div>
  );
};

interface ClassicalArabicDividerProps {
  className?: string;
}

export const ClassicalArabicDivider: React.FC<ClassicalArabicDividerProps> = ({
  className = '',
}) => (
  <div
    aria-hidden="true"
    className={`flex items-center justify-center gap-3 ${className}`}
  >
    <span className="h-[1px] flex-1 bg-gradient-to-l from-brass-400/70 via-brass-500/30 to-transparent" />
    <svg
      width="74"
      height="20"
      viewBox="0 0 74 20"
      fill="none"
      className="shrink-0 text-brass-400 drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]"
    >
      <path
        d="M2 10H23M51 10H72"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinecap="round"
        strokeOpacity="0.8"
      />
      <path
        d="M23 10C26 5.5 30 5.5 32 10C30 14.5 26 14.5 23 10Z"
        stroke="currentColor"
        strokeWidth="1.15"
      />
      <path
        d="M51 10C48 5.5 44 5.5 42 10C44 14.5 48 14.5 51 10Z"
        stroke="currentColor"
        strokeWidth="1.15"
      />
      {/* Coptic Cross Centerpiece */}
      <path
        d="M37 3V17M30 10H44"
        stroke="#F5E09B"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <circle cx="37" cy="10" r="2.2" fill="#231107" stroke="#F5E09B" strokeWidth="1.2" />
    </svg>
    <span className="h-[1px] flex-1 bg-gradient-to-r from-brass-400/70 via-brass-500/30 to-transparent" />
  </div>
);

interface JewelOnAirLightProps {
  isLive: boolean;
  isPoweredOn: boolean;
}

export const JewelOnAirLight: React.FC<JewelOnAirLightProps> = ({
  isLive,
  isPoweredOn,
}) => {
  const activeGlow = isLive;

  return (
    <div
      className="inline-flex items-center gap-2.5 rounded-full border border-brass-700/70 bg-mahogany-950/90 px-3.5 py-1.5 shadow-[inset_0_2px_5px_rgba(0,0,0,0.85),0_1px_0_rgba(245,224,155,0.2)]"
      role="status"
      aria-live="polite"
    >
      <span className="relative flex h-5 w-5 items-center justify-center rounded-full brass-plate p-[2px] shadow-[0_1px_3px_rgba(0,0,0,0.85)]">
        <span
          aria-hidden="true"
          className={`block h-full w-full rounded-full transition-all duration-300 ${
            activeGlow ? 'jewel-dome-live' : 'jewel-dome-idle'
          }`}
        />
      </span>
      <span className="font-kufi text-xs font-semibold tracking-wide text-dial-cream sm:text-sm">
        {activeGlow
          ? 'على الهوا مباشر'
          : isPoweredOn
            ? 'الراديو شغّال'
            : 'الجهاز مطفي'}
      </span>
    </div>
  );
};
