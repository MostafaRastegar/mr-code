'use client';

import { IconHelp, IconPlugConnected } from '@tabler/icons-react';
import { QUICK_GUIDE_SECTIONS } from './helpers';
import { AgentSetupGuide } from './AgentSetupGuide';

interface AgentHelpPanelProps {
  status: { state: string; binary?: string | null; version?: string | null } | null;
  detection: {
    available?: boolean;
    version?: string | null;
    binary?: string | null;
    error?: string | null;
  } | null;
  starting: boolean;
  ensureAgent: () => void;
  startAgent: () => void;
  openOpenCodeCenter: (tab: string) => void;
  openSettings: () => void;
}

export function AgentHelpPanel({
  status,
  detection,
  starting,
  ensureAgent,
  startAgent,
  openOpenCodeCenter,
  openSettings,
}: AgentHelpPanelProps) {
  return (
    <div className="forge-tab-panel forge-help-panel">
      <div className="forge-panel-head">
        <div>
          <h2 className="forge-panel-title">
            <IconHelp size={15} /> Help &amp; quick guide
          </h2>
          <p className="forge-panel-sub">
            Quick reference for MRCode Agent tabs, MRC slash commands (including the bundled
            mrc-* workflow commands), mentions, shortcuts, and connecting OpenCode.
          </p>
        </div>
      </div>

      <section className="forge-help-section" aria-label="Quick guide">
        <div className="forge-help-section-head">
          <h3>Quick guide</h3>
          <p>Everything the composer can do at a glance.</p>
        </div>
        <div className="forge-help-grid">
          {QUICK_GUIDE_SECTIONS.map((section) => (
            <div className="forge-help-card" key={section.title}>
              <strong>{section.title}</strong>
              <div className="forge-help-items">
                {section.items.map((item) => (
                  <div className="forge-help-item" key={`${section.title}:${item.label}`}>
                    <code>{item.label}</code>
                    <span>{item.description}</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="forge-help-section" aria-label="Connection setup">
        <div className="forge-help-section-head">
          <h3>
            <IconPlugConnected size={14} /> Connection setup
          </h3>
          <p>
            The same three-step setup shown on the intro screen. It stays available here even
            when the server is already connected.
          </p>
        </div>
        <div className="forge-help-setup">
          <AgentSetupGuide
            status={status}
            detection={detection}
            starting={starting}
            ensureAgent={ensureAgent}
            startAgent={startAgent}
            openOpenCodeCenter={openOpenCodeCenter}
            openSettings={openSettings}
          />
        </div>
      </section>
    </div>
  );
}
