import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle } from 'lucide-react';

interface ConfirmDialogModalProps {
  isOpen: boolean;
  titleId: string;
  title: string;
  description: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  onCancel: () => void;
  onConfirm: () => Promise<void> | void;
}

/**
 * Reusable vintage mahogany confirmation modal rendered via React Portal directly
 * into document.body so parent card stacking contexts or overflow rules can never
 * clip or paint over it.
 */
export const ConfirmDialogModal: React.FC<ConfirmDialogModalProps> = ({
  isOpen,
  titleId,
  title,
  description,
  confirmLabel = 'نعم، حذف',
  cancelLabel = 'رجوع',
  onCancel,
  onConfirm,
}) => {
  const [isConfirming, setIsConfirming] = useState(false);
  const cancelButtonRef = useRef<HTMLButtonElement | null>(null);
  const onCancelRef = useRef(onCancel);
  const isConfirmingRef = useRef(isConfirming);
  onCancelRef.current = onCancel;
  isConfirmingRef.current = isConfirming;

  useEffect(() => {
    if (!isOpen) {
      setIsConfirming(false);
      return;
    }

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    // Focus the safe Cancel button once when opening for accessible keyboard navigation
    const focusTimer = window.setTimeout(() => {
      cancelButtonRef.current?.focus();
    }, 0);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isConfirmingRef.current) {
        event.preventDefault();
        onCancelRef.current();
      }
    };

    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [isOpen]);

  if (!isOpen || typeof document === 'undefined') {
    return null;
  }

  const handleBackdropClick = (event: React.MouseEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget && !isConfirming) {
      onCancel();
    }
  };

  const handleConfirmClick = async () => {
    if (isConfirming) return;
    setIsConfirming(true);
    try {
      await onConfirm();
    } finally {
      setIsConfirming(false);
    }
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      dir="rtl"
      onClick={handleBackdropClick}
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
    >
      <div className="relative z-[10000] max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl border-2 border-brass-500 bg-mahogany-950 mahogany-cabinet p-5 text-right shadow-[0_24px_60px_rgba(0,0,0,0.95),inset_0_1px_0_rgba(245,224,155,0.2)] sm:p-6">
        <div className="flex items-start gap-3">
          <span
            aria-hidden="true"
            className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-red-500/70 bg-red-950/80 text-red-300 shadow-inner"
          >
            <AlertTriangle className="h-5 w-5" />
          </span>

          <div className="min-w-0 flex-1">
            <h3
              id={titleId}
              className="font-calligraphy text-2xl font-bold leading-snug text-dial-cream calligraphy-engraved"
            >
              {title}
            </h3>
            <p className="mt-2.5 break-words font-body text-base leading-relaxed text-dial-cream/95">
              {description}
            </p>
          </div>
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-end gap-3 border-t border-brass-700/45 pt-4">
          <button
            ref={cancelButtonRef}
            type="button"
            disabled={isConfirming}
            onClick={onCancel}
            className="inline-flex min-h-[44px] min-w-[96px] cursor-pointer items-center justify-center rounded-xl border border-brass-600 bg-mahogany-800 px-5 py-2 font-kufi text-xs font-bold text-dial-cream transition-colors hover:bg-mahogany-700 disabled:cursor-not-allowed disabled:opacity-60 sm:text-sm"
          >
            {cancelLabel}
          </button>

          <button
            type="button"
            disabled={isConfirming}
            onClick={() => void handleConfirmClick()}
            className="inline-flex min-h-[44px] min-w-[112px] cursor-pointer items-center justify-center rounded-xl border border-red-400 bg-red-800 px-5 py-2 font-kufi text-xs font-bold text-white shadow-md transition-colors hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-60 sm:text-sm"
          >
            {isConfirming ? 'جارٍ الحذف…' : confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
