import React from 'react';
import { AppSplashScreen } from '@/components/AppSplashScreen';
import { AdminStudioPage } from '@/pages/AdminStudioPage';

/**
 * Root component for the standalone Private Admin Broadcast Studio App.
 * Boots directly into the Vintage Studio Login & Control Room at '/'.
 */
export const AdminApp: React.FC = () => {
  return (
    <>
      <AppSplashScreen variant="admin" />
      <AdminStudioPage />
    </>
  );
};

export default AdminApp;
