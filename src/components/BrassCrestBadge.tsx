import React, { useEffect, useState } from 'react';
import { STATION_CONFIG } from '@/config/station';
import { BrassScrew } from '@/components/BrassHardware';

interface BrassCrestBadgeProps {
  logoUrl: string;
  stationName: string;
  compact?: boolean;
}

/**
 * Engraved Antique Brass Medallion integrating the Orthodox Lectern Radio Logo
 * inside a cast-brass frame with realistic metallic sheen and fallback SVG crest.
 */
export const BrassCrestBadge: React.FC<BrassCrestBadgeProps> = ({
  logoUrl,
  stationName,
  compact = false,
}) => {
  const [imgFailed, setImgFailed] = useState(false);

  const resolvedLogoSrc = logoUrl?.trim() || STATION_CONFIG.defaultLogoUrl;

  useEffect(() => {
    setImgFailed(false);
  }, [resolvedLogoSrc]);

  return (
    <div className="flex flex-col items-center text-center">
      {/* Cast Antique Brass Medallion Frame */}
      <div
        className={`relative rounded-[24px] brass-plate p-[5px] shadow-[0_14px_30px_rgba(0,0,0,0.85),0_2px_6px_rgba(0,0,0,0.7),inset_0_1px_2px_rgba(255,248,220,0.85)] ${
          compact ? 'h-24 w-24 sm:h-28 sm:w-28' : 'h-28 w-28 sm:h-32 sm:w-32'
        }`}
      >
        {/* Corner Rivets */}
        <BrassScrew rotationDeg={20} className="absolute right-1.5 top-1.5 z-10 scale-75" />
        <BrassScrew rotationDeg={-30} className="absolute left-1.5 top-1.5 z-10 scale-75" />
        <BrassScrew rotationDeg={75} className="absolute bottom-1.5 right-1.5 z-10 scale-75" />
        <BrassScrew rotationDeg={-60} className="absolute bottom-1.5 left-1.5 z-10 scale-75" />

        {/* Recessed Bronze Well */}
        <div className="relative flex h-full w-full items-center justify-center overflow-hidden rounded-[20px] border border-brass-900 bg-[#1a0f0a] p-1 shadow-[inset_0_4px_12px_rgba(0,0,0,0.9)]">
          {!imgFailed ? (
            <img
              src={resolvedLogoSrc}
              alt={`شعار ${stationName}`}
              onError={() => setImgFailed(true)}
              className="h-full w-full object-contain object-center"
            />
          ) : (
            /* Bespoke SVG Coptic Orthodox Heritage Crest Fallback */
            <svg
              viewBox="0 0 180 180"
              className="h-full w-full bg-mahogany-900"
              role="img"
              aria-label={`شعار ${stationName}`}
            >
              <defs>
                <linearGradient id="crestGold" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#F5E09B" />
                  <stop offset="45%" stopColor="#D4AF37" />
                  <stop offset="100%" stopColor="#8B6508" />
                </linearGradient>
              </defs>
              <rect
                x="6"
                y="6"
                width="168"
                height="168"
                rx="22"
                fill="#2D1609"
                stroke="url(#crestGold)"
                strokeWidth="3"
              />
              {/* Top Cross + Broadcast Waves */}
              <path
                d="M90 16V34M81 25H99"
                stroke="url(#crestGold)"
                strokeWidth="3.5"
                strokeLinecap="round"
              />
              <path
                d="M72 19C68 23 68 29 72 33M108 19C112 23 112 29 108 33"
                stroke="#F5E09B"
                strokeWidth="2"
                strokeLinecap="round"
                fill="none"
              />
              {/* Sanctuary Arch */}
              <path
                d="M44 134V82C44 56 64 40 90 40C116 40 136 56 136 82V134Z"
                fill="#522914"
                stroke="url(#crestGold)"
                strokeWidth="2.5"
              />
              {/* Central Cross & Scrolls Emblem */}
              <path
                d="M90 62V116M72 84H108"
                stroke="url(#crestGold)"
                strokeWidth="4.5"
                strokeLinecap="round"
              />
              <circle
                cx="90"
                cy="84"
                r="7"
                fill="#2D1609"
                stroke="#F5E09B"
                strokeWidth="2"
              />
              <text
                x="90"
                y="156"
                textAnchor="middle"
                fill="#F5E09B"
                fontSize="11"
                fontFamily="Amiri, serif"
              >
                {stationName}
              </text>
            </svg>
          )}

          {/* Subtle Engraved Metallic Specular Sheen */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 rounded-[20px] bg-gradient-to-tr from-black/25 via-transparent to-brass-200/20 shadow-[inset_0_1px_6px_rgba(255,243,209,0.28),inset_0_-3px_8px_rgba(12,5,1,0.75)]"
          />
        </div>
      </div>
    </div>
  );
};
