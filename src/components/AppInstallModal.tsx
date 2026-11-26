import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Download,
  Globe,
  MoreVertical,
  Share,
  Smartphone,
  X,
} from 'lucide-react';

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

interface AppInstallModalProps {
  isOpen: boolean;
  onClose: () => void;
  installPromptEvent: BeforeInstallPromptEvent | null;
  onTriggerPwaPrompt: () => Promise<boolean>;
  onApkDownloadStarted?: () => void;
}

/**
 * Vintage mahogany & antique-brass installation dialog offering listeners
 * both the direct native Android APK download and PWA browser installation.
 */
export const AppInstallModal: React.FC<AppInstallModalProps> = ({
  isOpen,
  onClose,
  installPromptEvent,
  onTriggerPwaPrompt,
  onApkDownloadStarted,
}) => {
  const [isPromptingPwa, setIsPromptingPwa] = useState(false);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen) {
      setIsPromptingPwa(false);
      return;
    }

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const focusTimer = window.setTimeout(() => {
      closeButtonRef.current?.focus();
    }, 0);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseRef.current();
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
    if (event.target === event.currentTarget) {
      onClose();
    }
  };

  const handlePwaClick = async () => {
    if (!installPromptEvent || isPromptingPwa) return;
    setIsPromptingPwa(true);
    try {
      const accepted = await onTriggerPwaPrompt();
      if (accepted) {
        onClose();
      }
    } finally {
      setIsPromptingPwa(false);
    }
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="app-install-modal-title"
      dir="rtl"
      onClick={handleBackdropClick}
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
    >
      <div className="relative z-[10000] max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-2xl border-2 border-brass-500 bg-mahogany-950 mahogany-cabinet p-5 text-right shadow-[0_24px_60px_rgba(0,0,0,0.95),inset_0_1px_0_rgba(245,224,155,0.2)] sm:p-6">
        {/* Modal Header */}
        <div className="flex items-start justify-between gap-3 border-b border-brass-700/45 pb-4">
          <div className="flex items-center gap-3">
            <span
              aria-hidden="true"
              className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-brass-400/75 brass-plate text-mahogany-950 shadow-md"
            >
              <Smartphone className="h-5 w-5" strokeWidth={2.2} />
              <span className="absolute -bottom-1 -left-1 flex h-4 w-4 items-center justify-center rounded-full border border-mahogany-950 bg-amber-300 text-mahogany-950">
                <Download className="h-2.5 w-2.5" strokeWidth={2.5} />
              </span>
            </span>
            <div>
              <h2
                id="app-install-modal-title"
                className="font-calligraphy text-2xl font-bold leading-snug text-dial-cream calligraphy-engraved"
              >
                تثبيت التطبيق
              </h2>
              <p className="font-kufi text-xs text-brass-300/90">
                اختر الطريقة المناسبة لهاتفك للاستماع المتواصل
              </p>
            </div>
          </div>

          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="إغلاق نافذة تثبيت التطبيق"
            className="inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-brass-700/80 bg-mahogany-900/90 text-brass-200 transition-colors hover:border-brass-400 hover:bg-mahogany-800 hover:text-dial-cream"
          >
            <X aria-hidden="true" className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-5 space-y-4">
          {/* Choice 1: Direct Android APK Download */}
          <section
            aria-label="تحميل تطبيق أندرويد المباشر"
            className="rounded-2xl border-2 border-brass-500/75 bg-mahogany-900/90 p-4 shadow-[inset_0_2px_10px_rgba(0,0,0,0.55)]"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <Smartphone
                  aria-hidden="true"
                  className="h-5 w-5 shrink-0 text-brass-300"
                />
                <h3 className="font-kufi text-sm font-bold text-dial-cream sm:text-base">
                  تحميل تطبيق أندرويد (APK المباشر)
                </h3>
              </div>
              <span
                dir="ltr"
                className="rounded-full border border-brass-500/60 bg-mahogany-950/90 px-2.5 py-0.5 font-kufi text-[11px] font-bold text-brass-200"
              >
                ~12 MB
              </span>
            </div>

            <p className="mt-2 font-body text-sm leading-relaxed text-brass-100/90">
              يعمل بكفاءة على جميع هواتف أندرويد في الخلفية وشاشة القفل
            </p>

            <a
              href="/downloads/AlMangalia-Radio.apk"
              download="AlMangalia-Radio.apk"
              onClick={() => onApkDownloadStarted?.()}
              className="mt-3.5 flex min-h-[46px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-brass-200 brass-plate px-4 py-2.5 font-kufi text-sm font-bold text-mahogany-950 shadow-md transition-transform duration-150 hover:scale-[1.01] active:scale-[0.99]"
            >
              <Download aria-hidden="true" className="h-4 w-4 shrink-0" strokeWidth={2.4} />
              <span>تحميل تطبيق أندرويد الآن (APK)</span>
            </a>
          </section>

          {/* Choice 2: PWA Browser Installation */}
          <section
            aria-label="تثبيت كتطبيق ويب"
            className="rounded-2xl border border-brass-700/75 bg-mahogany-950/90 p-4 shadow-[inset_0_2px_10px_rgba(0,0,0,0.6)]"
          >
            <div className="flex items-center gap-2.5">
              <Globe
                aria-hidden="true"
                className="h-5 w-5 shrink-0 text-brass-300"
              />
              <h3 className="font-kufi text-sm font-bold text-dial-cream sm:text-base">
                تثبيت كتطبيق ويب (PWA)
              </h3>
            </div>

            {installPromptEvent ? (
              <div className="mt-3 space-y-2.5">
                <p className="font-body text-sm leading-relaxed text-brass-200/90">
                  ثبّت الإذاعة مباشرةً على الشاشة الرئيسية دون تحميل ملف خارجي.
                </p>
                <button
                  type="button"
                  disabled={isPromptingPwa}
                  onClick={() => void handlePwaClick()}
                  className="flex min-h-[46px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-brass-400/85 bg-mahogany-800 px-4 py-2.5 font-kufi text-sm font-bold text-dial-glow shadow-sm transition-colors hover:border-brass-300 hover:bg-mahogany-700 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <Download aria-hidden="true" className="h-4 w-4 shrink-0" />
                  <span>
                    {isPromptingPwa ? 'جارٍ التثبيت…' : 'تثبيت كتطبيق ويب الآن'}
                  </span>
                </button>
              </div>
            ) : (
              <div className="mt-3 space-y-2.5 rounded-xl border border-brass-700/45 bg-mahogany-900/65 p-3">
                <p className="font-kufi text-xs font-bold text-brass-300">
                  خطوات التثبيت السريع على الشاشة الرئيسية:
                </p>

                <div className="flex items-start gap-2.5 font-body text-sm leading-relaxed text-dial-cream/95">
                  <Share
                    aria-hidden="true"
                    className="mt-1 h-4 w-4 shrink-0 text-brass-300"
                  />
                  <p>
                    <span className="font-kufi text-xs font-bold text-brass-200">
                      iOS:{' '}
                    </span>
                    اضغط على زر المشاركة (Share) ثم &quot;إضافة إلى الشاشة الرئيسية&quot; (Add to Home Screen).
                  </p>
                </div>

                <div className="flex items-start gap-2.5 border-t border-brass-800/60 pt-2 font-body text-sm leading-relaxed text-dial-cream/95">
                  <MoreVertical
                    aria-hidden="true"
                    className="mt-1 h-4 w-4 shrink-0 text-brass-300"
                  />
                  <p>
                    <span className="font-kufi text-xs font-bold text-brass-200">
                      Android Chrome:{' '}
                    </span>
                    اضغط على الثلاث نقاط أعلى المتصفح ثم &quot;تثبيت التطبيق&quot;.
                  </p>
                </div>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>,
    document.body
  );
};
