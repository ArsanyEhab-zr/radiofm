import React from 'react';
import { BrassScrew } from '@/components/BrassHardware';
import { STATION_CONFIG } from '@/config/station';

interface WoodenSignatureFooterProps {
  signature?: string;
}

/**
 * Engraved classic dark-mahogany wooden developer nameplate mounted at the bottom
 * of the radio chassis, framed with antique brass rivets and warm gold-etched lettering.
 */
export const WoodenSignatureFooter: React.FC<WoodenSignatureFooterProps> = ({
  signature = STATION_CONFIG.developerSignature,
}) => {
  return (
    <footer
      aria-label="توقيع مطور التطبيق"
      className="relative z-10 mx-auto mt-2.5 w-full max-w-2xl sm:mt-3"
    >
      <div className="relative mx-auto max-w-sm overflow-hidden rounded-2xl border-2 border-brass-700/80 mahogany-cabinet p-1 shadow-[0_14px_28px_rgba(0,0,0,0.82),inset_0_1px_1px_rgba(245,224,155,0.2)]">
        {/* Carved Recessed Walnut Nameplate */}
        <div className="relative rounded-xl border border-brass-600/55 bg-gradient-to-b from-[#291308] via-[#1c0c04] to-[#130702] px-6 py-2 text-center shadow-[inset_0_4px_12px_rgba(0,0,0,0.92),inset_0_-1px_0_rgba(245,224,155,0.22)]">
          {/* 4 Antique Brass Corner Rivets */}
          <BrassScrew
            rotationDeg={24}
            className="absolute right-2.5 top-2.5 scale-75 opacity-90"
          />
          <BrassScrew
            rotationDeg={-38}
            className="absolute left-2.5 top-2.5 scale-75 opacity-90"
          />
          <BrassScrew
            rotationDeg={68}
            className="absolute bottom-2.5 right-2.5 scale-75 opacity-90"
          />
          <BrassScrew
            rotationDeg={-18}
            className="absolute bottom-2.5 left-2.5 scale-75 opacity-90"
          />

          <div
            aria-hidden="true"
            className="mx-auto mb-1.5 h-[1px] w-24 bg-gradient-to-r from-transparent via-brass-400/75 to-transparent"
          />

          <p className="font-kufi text-[10px] font-semibold tracking-widest text-brass-300/75">
            تصميم وتطوير
          </p>

          <p
            dir="ltr"
            data-testid="developer-wooden-signature"
            className="mt-0.5 font-calligraphy text-xl font-bold tracking-wide text-brass-200 calligraphy-engraved sm:text-2xl"
          >
            {signature}
          </p>

          <div
            aria-hidden="true"
            className="mx-auto mt-1.5 h-[1px] w-24 bg-gradient-to-r from-transparent via-brass-400/75 to-transparent"
          />
        </div>
      </div>
    </footer>
  );
};
