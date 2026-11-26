import type { CapacitorConfig } from '@capacitor/cli';

/**
 * Capacitor production configuration for the Public Listener App (Google Play Store).
 * Build web assets first with `npm run build:listener`, then sync into `android-listener`.
 */
const config: CapacitorConfig = {
  appId: 'org.marbotrs.radio',
  appName: 'راديو المنجلية الأرثوذكسية',
  webDir: 'dist-listener',
  server: {
    androidScheme: 'https',
    cleartext: false,
  },
  android: {
    path: 'android-listener',
    backgroundColor: '#160c08',
    allowMixedContent: false,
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
