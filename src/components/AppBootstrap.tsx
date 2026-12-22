'use client';

import dynamic from 'next/dynamic';
import { startupController } from '../lib/startup/controller';
import { startupPhase } from '../stores/startup';

if (typeof window !== 'undefined') {
  (window as any).startupController = startupController;
  if (startupPhase.getState() === 'Idle') {
    startupController.markBooting();
  }
}

const AppShell = dynamic(() => import('./AppShell'), {
  ssr: false,
  loading: () => null,
});

export default function AppBootstrap() {
  return <AppShell />;
}
