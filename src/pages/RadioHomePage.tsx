import React, { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Capacitor } from '@capacitor/core';
import { Download, Share2, Smartphone, WifiOff } from 'lucide-react';
import {
  AppInstallModal,
  type BeforeInstallPromptEvent,
} from '@/components/AppInstallModal';
import {
  BrassCornerProtector,
  ClassicalArabicDivider,
  JewelOnAirLight,
} from '@/components/BrassHardware';
import { FrequencyDial } from '@/components/FrequencyDial';
import { MainRadioControls } from '@/components/RotaryControls';
import { SpeakerGrille } from '@/components/SpeakerGrille';
import { WoodenSignatureFooter } from '@/components/WoodenSignatureFooter';
import { SAIDI_COPY } from '@/config/station';
import { useRadioEngine } from '@/hooks/useRadioEngine';
import type { ToastNotice } from '@/types/radio';

const GOOGLE_PLAY_APP_URL =
  'https://play.google.com/store/apps/details?id=org.marbotrs.radio';

const isLocalhostUrl = (rawUrl: string): boolean => {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '[::1]' ||
      host === '0.0.0.0'
    );
  } catch {
    return true;
  }
};

const resolvePublicShareUrl = (): string => {
  if (Capacitor.isNativePlatform() || typeof window === 'undefined') {
    return GOOGLE_PLAY_APP_URL;
  }

  const hostname = window.location.hostname.toLowerCase();
  const isLocalHost =
    !hostname ||
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '[::1]' ||
    hostname === '0.0.0.0';

  if (isLocalHost) {
    return GOOGLE_PLAY_APP_URL;
  }

  const configuredSiteUrl = import.meta.env?.VITE_SITE_URL
    ?.trim()
    .replace(/\/+$/, '');
  if (configuredSiteUrl && !isLocalhostUrl(configuredSiteUrl)) {
    return configuredSiteUrl;
  }

  const origin = window.location.origin;
  if (origin && !isLocalhostUrl(origin)) {
    return origin;
  }

  return GOOGLE_PLAY_APP_URL;
};

const detectStandaloneApp = (): boolean => {
  if (Capacitor.isNativePlatform()) return true;
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
};

/**
 * Public Listener Radio Page (Standalone Listener App — ZERO Admin routes or links).
 * Single-stream 24/7 Cairo-time prayer & hymns radio designed for Google Play release.
 */
export const RadioHomePage: React.FC = () => {
  const {
    radioState,
    cairoTime,
    broadcastMode,
    nowPlayingTitle,
    nextPrayer,
    isPoweredOn,
    volume,
    status,
    statusHeadline,
    audioLevel,
    togglePower,
    setVolume,
    retryPlayback,
  } = useRadioEngine();

  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [toast, setToast] = useState<ToastNotice | null>(null);
  const [installPromptEvent, setInstallPromptEvent] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [isStandaloneApp, setIsStandaloneApp] = useState<boolean>(
    detectStandaloneApp
  );
  const [isInstallModalOpen, setIsInstallModalOpen] = useState<boolean>(false);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  useEffect(() => {
    if (Capacitor.isNativePlatform() || typeof window === 'undefined') {
      setIsStandaloneApp(true);
      return;
    }

    const standaloneQuery = window.matchMedia('(display-mode: standalone)');
    const syncStandaloneState = () => {
      setIsStandaloneApp(detectStandaloneApp());
    };
    syncStandaloneState();

    const handleBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      setInstallPromptEvent(event as BeforeInstallPromptEvent);
    };
    const handleAppInstalled = () => {
      setInstallPromptEvent(null);
      setIsInstallModalOpen(false);
      setIsStandaloneApp(true);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);
    standaloneQuery.addEventListener('change', syncStandaloneState);

    return () => {
      window.removeEventListener(
        'beforeinstallprompt',
        handleBeforeInstallPrompt
      );
      window.removeEventListener('appinstalled', handleAppInstalled);
      standaloneQuery.removeEventListener('change', syncStandaloneState);
    };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const handleInstallWebApp = async (): Promise<boolean> => {
    if (!installPromptEvent) return false;
    try {
      await installPromptEvent.prompt();
      const choice = await installPromptEvent.userChoice;
      if (choice.outcome === 'accepted') {
        setInstallPromptEvent(null);
        return true;
      }
      return false;
    } catch {
      return false;
    }
  };

  const copyShareUrlFallback = async (url: string): Promise<boolean> => {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(url);
        return true;
      } catch {
        // Fall through to legacy textarea copy
      }
    }

    if (typeof document === 'undefined') return false;
    const textarea = document.createElement('textarea');
    textarea.value = url;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    let copied = false;
    try {
      copied = document.execCommand('copy');
    } catch {
      copied = false;
    }
    document.body.removeChild(textarea);
    return copied;
  };

  const handleShareBlessing = async () => {
    const shareUrl = resolvePublicShareUrl();
    const shareData = {
      title: 'راديو المنجلية الأرثوذكسية',
      text: 'استمع إلى البث المباشر لصلوات وتسابيح راديو المنجلية الأرثوذكسية',
      url: shareUrl,
    };

    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share(shareData);
        return;
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
      }
    }

    const copied = await copyShareUrlFallback(shareUrl);
    setToast({
      id: String(Date.now()),
      message: copied
        ? 'تم نسخ رابط الإذاعة بنجاح'
        : `انسخ رابط الإذاعة وشاركه مع أحبائك: ${shareUrl}`,
      tone: 'brass',
    });
  };

  const handleTogglePower = () => {
    const turningOn = !isPoweredOn;
    togglePower();
    if (turningOn && broadcastMode === 'idle') {
      setToast({
        id: String(Date.now()),
        message: SAIDI_COPY.emptyGapPlayNotice,
        tone: 'brass',
      });
    }
  };

  const handleCloseInstallModal = useCallback(() => {
    setIsInstallModalOpen(false);
  }, []);

  // Decorative left knob angle smoothly tracks hour of day in Cairo
  const dialKnobAngleDeg =
    -120 + (cairoTime.secondsSinceMidnight / 86_400) * 240;

  return (
    <div className="relative flex min-h-dvh flex-col items-center justify-center px-3 py-3 sm:px-6 sm:py-4">
      <div aria-hidden="true" className="grain-overlay fixed inset-0 z-0" />

      <a
        href="#radio-cabinet"
        className="sr-only focus:not-sr-only focus:fixed focus:right-4 focus:top-4 focus:z-[9500] focus:rounded-lg focus:brass-plate focus:px-4 focus:py-2 focus:font-kufi focus:text-sm focus:font-bold focus:text-mahogany-950"
      >
        الانتقال إلى جهاز الراديو
      </a>

      {!isOnline && (
        <div
          role="alert"
          className="relative z-10 mx-auto mb-3 flex w-full max-w-2xl items-center gap-3 rounded-xl border border-amber-500/70 bg-mahogany-900 px-4 py-3 font-kufi text-sm text-dial-cream shadow-lg"
        >
          <WifiOff aria-hidden="true" className="h-5 w-5 shrink-0 text-amber-400" />
          <span>
            الإنترنت مقطوع عندك دلوقتي.. أول ما الشبكة ترجع، الراديو هيربط لوحده ويشتغل بصوت صافي.
          </span>
        </div>
      )}

      {/* Main Vintage Mahogany & Brass Radio Chassis (Pure Pocket Radio Player) */}
      <main id="radio-cabinet" className="relative z-10 mx-auto w-full max-w-2xl">
        <h1 className="sr-only">{radioState.station_name}</h1>
        <div className="relative z-0 overflow-hidden rounded-[26px] border-2 border-brass-700/85 mahogany-cabinet px-3.5 py-4 shadow-cabinet sm:p-5">
          <BrassCornerProtector corner="top-right" />
          <BrassCornerProtector corner="top-left" />
          <BrassCornerProtector corner="bottom-right" />
          <BrassCornerProtector corner="bottom-left" />

          <div className="relative z-10">
            {/* Web-Only Install App Header Bar (hidden in Capacitor Android & standalone PWA) */}
            {!isStandaloneApp && (
              <header className="mb-2.5 flex items-center justify-between gap-2 rounded-xl border border-brass-700/50 bg-mahogany-950/65 px-3 py-1.5 shadow-inner">
                <span className="truncate font-kufi text-xs font-bold text-brass-200/95 sm:text-sm">
                  {radioState.station_name}
                </span>
                <button
                  type="button"
                  onClick={() => setIsInstallModalOpen(true)}
                  className="inline-flex min-h-[34px] shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-brass-300/85 brass-plate px-3 py-1 font-kufi text-xs font-bold text-mahogany-950 shadow-sm transition-transform duration-150 hover:scale-[1.02] active:scale-[0.98]"
                >
                  <span className="relative inline-flex items-center">
                    <Smartphone
                      aria-hidden="true"
                      className="h-3.5 w-3.5"
                      strokeWidth={2.3}
                    />
                    <Download
                      aria-hidden="true"
                      className="-ms-1 -mt-2 h-2.5 w-2.5 rounded-full bg-amber-200 text-mahogany-950"
                      strokeWidth={2.6}
                    />
                  </span>
                  <span>تثبيت التطبيق</span>
                </button>
              </header>
            )}

            {/* Conditional Live Broadcast Banner & Red Jewel Light (ONLY visible when is_live === true) */}
            {radioState.is_live && (
              <div
                data-testid="live-broadcast-banner"
                className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-500/75 bg-gradient-to-l from-red-950/90 via-[#3b0d0c]/95 to-mahogany-950/95 px-4 py-2 shadow-[0_0_24px_rgba(220,38,38,0.35)]"
              >
                <JewelOnAirLight isLive isPoweredOn={isPoweredOn} />
                <p className="font-kufi text-xs font-bold text-red-100 sm:text-sm">
                  بث مباشر الآن: {radioState.live_title}
                </p>
              </div>
            )}

            {/* Centerpiece Woven Speaker Grille + Coptic Rosette + Station Logo */}
            <SpeakerGrille
              logoUrl={radioState.logo_url}
              stationName={radioState.station_name}
              isPoweredOn={isPoweredOn}
              audioLevel={audioLevel}
            />

            <ClassicalArabicDivider className="my-2 sm:my-2.5" />

            {/* Illuminated Amber Glass Dial + Live Cairo Clock + Now Playing & Up Next */}
            <FrequencyDial
              isPoweredOn={isPoweredOn}
              cairoTime={cairoTime}
              broadcastMode={broadcastMode}
              nowPlayingTitle={nowPlayingTitle}
              nextPrayer={nextPrayer}
              status={status}
              statusHeadline={statusHeadline}
              onRetry={retryPlayback}
            />

            <div
              aria-hidden="true"
              className="my-2 h-1.5 w-full rounded-full brass-trim-horizontal opacity-90 shadow-[0_2px_4px_rgba(0,0,0,0.75)] sm:my-2.5"
            />

            {/* Recessed Walnut Control Deck: One Giant Play/Stop Brass Button + Simple Volume + Share */}
            <section
              aria-label="أزرار التحكم في الراديو"
              className="space-y-2 rounded-2xl border border-brass-700/65 walnut-deck p-2.5 shadow-[inset_0_6px_16px_rgba(0,0,0,0.85)] sm:p-3.5"
            >
              <MainRadioControls
                isPoweredOn={isPoweredOn}
                volume={volume}
                dialAngleDeg={dialKnobAngleDeg}
                onTogglePower={handleTogglePower}
                onChangeVolume={setVolume}
              />

              {/* Compact Share Blessing Row */}
              <div className="flex flex-wrap items-center gap-2 border-t border-brass-700/35 pt-2">
                <button
                  type="button"
                  onClick={() => void handleShareBlessing()}
                  className="flex min-h-[38px] flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl border border-brass-600/80 bg-mahogany-900/95 px-3 py-1.5 text-center font-kufi text-xs font-bold leading-snug text-brass-200 shadow-md transition-colors hover:border-brass-300 hover:bg-mahogany-800 hover:text-dial-cream sm:text-sm"
                >
                  <Share2
                    aria-hidden="true"
                    className="h-4 w-4 shrink-0 text-brass-400"
                    strokeWidth={2.2}
                  />
                  <span>{SAIDI_COPY.shareButton}</span>
                </button>
              </div>
            </section>
          </div>
        </div>
      </main>

      {/* Engraved Classic Wooden Developer Signature Plate */}
      <WoodenSignatureFooter />

      {!isStandaloneApp && (
        <AppInstallModal
          isOpen={isInstallModalOpen}
          onClose={handleCloseInstallModal}
          installPromptEvent={installPromptEvent}
          onTriggerPwaPrompt={handleInstallWebApp}
          onApkDownloadStarted={() => {
            setToast({
              id: String(Date.now()),
              message: 'بدأ تحميل تطبيق أندرويد (AlMangalia-Radio.apk)…',
              tone: 'brass',
            });
          }}
        />
      )}

      {toast &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="status"
            aria-live="polite"
            dir="rtl"
            className="fixed bottom-5 left-1/2 z-[9000] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 rounded-xl border-2 border-brass-400 bg-mahogany-900 px-4 py-3 text-center font-kufi text-sm font-semibold leading-relaxed text-dial-cream shadow-[0_14px_30px_rgba(0,0,0,0.9)]"
          >
            {toast.message}
          </div>,
          document.body
        )}
    </div>
  );
};
