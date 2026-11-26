import React from 'react';
import { BrassCrestBadge } from '@/components/BrassCrestBadge';

interface SpeakerGrilleProps {
  logoUrl: string;
  stationName: string;
  isPoweredOn: boolean;
  audioLevel: number;
}

/**
 * Centerpiece vintage wooden speaker grille with woven acoustic mesh
 * behind a laser-cut SVG Coptic/Arabic geometric brass rosette and the
 * engraved Church Logo brass badge mounted at its heart.
 */
export const SpeakerGrille: React.FC<SpeakerGrilleProps> = ({
  logoUrl,
  stationName,
  isPoweredOn,
  audioLevel,
}) => {
  const glowOpacity = isPoweredOn ? 0.14 + audioLevel * 0.28 : 0.03;

  return (
    <section
      aria-label={`شبكة سماعة الراديو وشعار ${stationName}`}
      className="relative overflow-hidden rounded-2xl border-2 border-brass-700/80 p-1.5 shadow-[inset_0_4px_14px_rgba(0,0,0,0.9),0_2px_0_rgba(245,224,155,0.2)] brass-plate"
    >
      <div className="relative flex min-h-[132px] flex-col items-center justify-center overflow-hidden rounded-xl border border-mahogany-950 speaker-mesh px-4 py-2.5 sm:min-h-[156px] sm:px-8 sm:py-3">
        {/* Subtle Warm Acoustic Vacuum Resonance Behind Grille */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 transition-opacity duration-150"
          style={{
            opacity: glowOpacity,
            background:
              'radial-gradient(circle at 50% 50%, rgba(255, 191, 70, 0.72) 0%, rgba(197, 155, 39, 0.18) 45%, transparent 74%)',
          }}
        />

        {/* Laser-Cut SVG Coptic & Arabic Geometric Brass Rosette Lattice */}
        <svg
          aria-hidden="true"
          viewBox="0 0 600 320"
          preserveAspectRatio="xMidYMid slice"
          className="pointer-events-none absolute inset-0 h-full w-full opacity-55"
        >
          <defs>
            <linearGradient id="rosetteBrass" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#F5E09B" stopOpacity="0.85" />
              <stop offset="50%" stopColor="#C59B27" stopOpacity="0.65" />
              <stop offset="100%" stopColor="#8B6508" stopOpacity="0.55" />
            </linearGradient>
          </defs>

          {/* Horizontal Acoustic Slats */}
          {[42, 74, 106, 138, 170, 202, 234, 266].map((y) => (
            <line
              key={y}
              x1="18"
              y1={y}
              x2="582"
              y2={y}
              stroke="url(#rosetteBrass)"
              strokeWidth="1.2"
              strokeOpacity="0.28"
            />
          ))}

          {/* Concentric Brass Rosette Rings */}
          <circle
            cx="300"
            cy="160"
            r="138"
            fill="none"
            stroke="url(#rosetteBrass)"
            strokeWidth="2.4"
          />
          <circle
            cx="300"
            cy="160"
            r="122"
            fill="none"
            stroke="url(#rosetteBrass)"
            strokeWidth="1.2"
            strokeDasharray="6 5"
          />
          <circle
            cx="300"
            cy="160"
            r="104"
            fill="none"
            stroke="url(#rosetteBrass)"
            strokeWidth="1.8"
          />

          {/* 8-Pointed Coptic/Arabesque Interlaced Squares */}
          <rect
            x="202"
            y="62"
            width="196"
            height="196"
            fill="none"
            stroke="url(#rosetteBrass)"
            strokeWidth="1.4"
            strokeOpacity="0.55"
          />
          <rect
            x="202"
            y="62"
            width="196"
            height="196"
            fill="none"
            stroke="url(#rosetteBrass)"
            strokeWidth="1.4"
            strokeOpacity="0.55"
            transform="rotate(45 300 160)"
          />

          {/* Side Arch Acoustic Columns */}
          <path
            d="M72 280V78C72 52 92 34 118 34C144 34 164 52 164 78V280"
            fill="none"
            stroke="url(#rosetteBrass)"
            strokeWidth="1.5"
            strokeOpacity="0.45"
          />
          <path
            d="M436 280V78C436 52 456 34 482 34C508 34 528 52 528 78V280"
            fill="none"
            stroke="url(#rosetteBrass)"
            strokeWidth="1.5"
            strokeOpacity="0.45"
          />
        </svg>

        {/* Engraved Church Logo Brass Badge */}
        <div className="relative z-10">
          <BrassCrestBadge
            logoUrl={logoUrl}
            stationName={stationName}
          />
        </div>
      </div>
    </section>
  );
};
