import React from 'react';
import { AppSplashScreen } from '@/components/AppSplashScreen';
import { RadioHomePage } from '@/pages/RadioHomePage';

/**
 * Root component for the standalone Public Listener Radio App (Google Play).
 * Strictly isolated from all Admin components, routes, and auth logic.
 */
export const ListenerApp: React.FC = () => {
  return (
    <>
      <AppSplashScreen variant="listener" />
      <RadioHomePage />
    </>
  );
};

export default ListenerApp;
