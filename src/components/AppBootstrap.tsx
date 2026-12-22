'use client';

import dynamic from 'next/dynamic';
import { startupController } from '../lib/startup/controller';

if (typeof window !== 'undefined') {
  (window as any).startupController = startupController;
  startupController.markBooting();
}

const AppShell = dynamic(() => import('./AppShell'), {
  ssr: false,
  loading: () => null,
});

export default function AppBootstrap() {
  return <AppShell />;
}
