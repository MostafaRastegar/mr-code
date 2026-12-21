'use client';

import dynamic from 'next/dynamic';
import { warmupJIT, scheduleBackgroundCompilation } from '../lib/code-cache';
import { startupController } from '../lib/startup/controller';

if (typeof window !== 'undefined') {
  startupController.markBooting();
  warmupJIT();
  scheduleBackgroundCompilation();

  (window as any).startupController = startupController;
}

const AppShell = dynamic(() => import('../components/AppShell'), {
  ssr: false,
  loading: () => null,
});

export default function Page() {
  return <AppShell />;
}
