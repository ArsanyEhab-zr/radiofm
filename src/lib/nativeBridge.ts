import { Capacitor } from '@capacitor/core';
import { App as CapacitorApp } from '@capacitor/app';
import { StatusBar, Style } from '@capacitor/status-bar';

export type NativeAppRole = 'listener' | 'admin';

/**
 * Configures Android native StatusBar and hardware Back button behavior when
 * running inside a Capacitor APK/AAB. No-op on standard web browsers/PWAs.
 */
export const initNativeAndroidBridge = (role: NativeAppRole): (() => void) => {
  if (!Capacitor.isNativePlatform()) {
    return () => {};
  }

  // Match the vintage dark mahogany frame (#1a0f0a) with crisp light icons
  void StatusBar.setOverlaysWebView({ overlay: false }).catch(() => {});
  void StatusBar.setBackgroundColor({ color: '#1a0f0a' }).catch(() => {});
  void StatusBar.setStyle({ style: Style.Dark }).catch(() => {});

  const backListenerPromise = CapacitorApp.addListener('backButton', () => {
    const openDialog = document.querySelector<HTMLElement>('[role="dialog"]');
    if (openDialog) {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      return;
    }

    if (role === 'listener') {
      // Minimize Listener app instead of terminating so radio playback continues
      void CapacitorApp.minimizeApp().catch(() => {});
      return;
    }

    if (window.history.length > 1) {
      window.history.back();
    } else {
      void CapacitorApp.minimizeApp().catch(() => {});
    }
  });

  return () => {
    void backListenerPromise.then((handle) => handle.remove()).catch(() => {});
  };
};
