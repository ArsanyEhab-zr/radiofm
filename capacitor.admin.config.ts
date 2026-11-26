import type { CapacitorConfig } from '@capacitor/cli';

/**
 * Capacitor production configuration for the Private Admin Broadcast Studio APK.
 * Strictly separated from the public Listener App for church broadcast servants only.
 * Build web assets first with `npm run build:admin`, then sync into `android-admin`.
 */
const config: CapacitorConfig = {
  appId: 'org.mangalia.studio',
  appName: 'إدارة راديو المنجلية',
  webDir: 'dist-admin',
  server: {
    androidScheme: 'https',
    cleartext: false,
  },
  android: {
    path: 'android-admin',
    backgroundColor: '#160c08',
    allowMixedContent: false,
    // Keep false so Android WebView uses Chromium's native InputConnection
    // (captureInput: true uses a dummy BaseInputConnection that breaks React
    // controlled inputs, Arabic IME composition, and clipboard paste).
    captureInput: false,
  },
  plugins: {
    StatusBar: {
      style: 'DARK',
      backgroundColor: '#160c08',
      overlaysWebView: false,
    },
    SplashScreen: {
      backgroundColor: '#160c08',
      launchAutoHide: true,
      launchShowDuration: 350,
      launchFadeOutDuration: 250,
    },
  },
};

export default config;
