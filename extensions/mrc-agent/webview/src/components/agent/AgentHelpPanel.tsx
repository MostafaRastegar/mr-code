'use client';

import { IconHelp } from '@tabler/icons-react';
import { QUICK_GUIDE_SECTIONS } from './helpers';

export function AgentHelpPanel() {
  return (
    <div className="forge-tab-panel forge-help-panel">
      <div className="forge-panel-head">
        <div>
          <h2 className="forge-panel-title">
            <IconHelp size={15} /> Help &amp; quick guide
          </h2>
          <p className="forge-panel-sub">
            Quick reference for MRCode Agent tabs, MRC slash commands (including the bundled
            mrc-* workflow commands), mentions, and shortcuts.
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
    </div>
  );
}
