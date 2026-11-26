import React from 'react';
import ReactDOM from 'react-dom/client';
import { Capacitor } from '@capacitor/core';
import AdminApp from '@/apps/AdminApp';
import { initNativeAndroidBridge } from '@/lib/nativeBridge';
import '@/index.css';

if ('serviceWorker' in navigator) {
  if (import.meta.env.PROD && !Capacitor.isNativePlatform()) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch(() => {
        // Service worker registration failure should never block Admin Studio
      });
    });
  } else {
    navigator.serviceWorker
      .getRegistrations()
      .then((registrations) => {
        for (const registration of registrations) {
          void registration.unregister();
        }
      })
      .catch(() => {
        // Ignore if service worker access is restricted
      });
  }
}

initNativeAndroidBridge('admin');

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AdminApp />
  </React.StrictMode>
);
