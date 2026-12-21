'use client';

import { useState } from 'react';
import DebugToolbar from './DebugToolbar';
import VariablesPanel from './VariablesPanel';
import CallStackPanel from './CallStackPanel';
import DebugConsole from './DebugConsole';
import './DebugView.css';

export default function DebugView() {
  const [selectedPanel, setSelectedPanel] = useState<'variables' | 'callstack' | 'console'>(
    'variables'
  );

  return (
    <div className="debug-view" role="region" aria-label="Debug">
      <div className="debug-header">
        <h3>RUN AND DEBUG</h3>
      </div>

      <DebugToolbar />

      <div className="debug-content">
        <div className="panel-tabs">
          <button
            className={`tab${selectedPanel === 'variables' ? ' active' : ''}`}
            onClick={() => setSelectedPanel('variables')}
          >
            Variables
          </button>
          <button
            className={`tab${selectedPanel === 'callstack' ? ' active' : ''}`}
            onClick={() => setSelectedPanel('callstack')}
          >
            Call Stack
          </button>
          <button
            className={`tab${selectedPanel === 'console' ? ' active' : ''}`}
            onClick={() => setSelectedPanel('console')}
          >
            Debug Console
          </button>
        </div>

        <div className="panel-content">
          {selectedPanel === 'variables' && <VariablesPanel />}
          {selectedPanel === 'callstack' && <CallStackPanel />}
          {selectedPanel === 'console' && <DebugConsole />}
        </div>
      </div>
    </div>
  );
}
