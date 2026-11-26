import React from 'react';
import { playMechanicalSwitchClick } from '@/lib/soundEffects';

interface MechanicalSwitchProps {
  checked: boolean;
  disabled?: boolean;
  onLabel: string;
  offLabel: string;
  onChange: (nextChecked: boolean) => void;
  id?: string;
}

/**
 * Heavy tactile brass bat-handle toggle switch styled after vintage broadcast
 * mixing consoles. Supports keyboard Space/Enter and screen-reader switch role.
 */
export const MechanicalSwitch: React.FC<MechanicalSwitchProps> = ({
  checked,
  disabled = false,
  onLabel,
  offLabel,
  onChange,
  id,
}) => {
  const handleToggle = () => {
    if (disabled) return;
    playMechanicalSwitchClick(0.75);
    onChange(!checked);
  };

  return (
    <div className="flex w-full max-w-[260px] flex-col items-center gap-2 rounded-xl border border-brass-700/75 bg-mahogany-950/90 px-4 py-3.5 text-center shadow-[inset_0_3px_8px_rgba(0,0,0,0.85)]">
      <span
        className={`font-kufi text-xs font-bold leading-relaxed tracking-wide ${
          checked ? 'text-red-400' : 'text-brass-300/75'
        }`}
      >
        {onLabel}
      </span>

      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={handleToggle}
        className="group relative flex h-24 w-16 cursor-pointer items-center justify-center rounded-xl border-2 border-brass-700 brass-plate p-1.5 shadow-[0_8px_16px_rgba(0,0,0,0.8)] transition-transform active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
      >
        {/* Recessed Switch Housing Well */}
        <span className="relative flex h-full w-full items-center justify-center rounded-lg border border-mahogany-950 bg-mahogany-950 shadow-[inset_0_4px_10px_rgba(0,0,0,0.95)]">
          {/* Hex Nut Base Collar */}
          <span
            aria-hidden="true"
            className="h-7 w-7 rounded-full border border-brass-900 brass-plate shadow-md"
          />
          {/* Articulated Brass Bat Handle */}
          <span
            aria-hidden="true"
            className={`absolute h-10 w-4 rounded-full border border-brass-900 brass-plate shadow-[0_6px_12px_rgba(0,0,0,0.85)] transition-transform duration-200 ease-out motion-safe-transition ${
              checked ? '-translate-y-4 rotate-[-6deg]' : 'translate-y-4 rotate-[6deg]'
            }`}
          >
            <span className="mx-auto mt-1 block h-2.5 w-2.5 rounded-full bg-brass-200/80" />
          </span>
        </span>
      </button>

      <span
        className={`font-kufi text-xs font-semibold ${
          !checked ? 'text-dial-cream' : 'text-brass-300/60'
        }`}
      >
        {offLabel}
      </span>
    </div>
  );
};
