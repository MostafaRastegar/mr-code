'use client';

import { useEffect, useState } from 'react';
import { useStoreValue } from '../lib/hooks';
import { callStack } from '../lib/stores';
import type { StackFrame } from '../lib/types';
import { IconStack2 } from '@tabler/icons-react';
import './CallStackPanel.css';

export default function CallStackPanel() {
  const frames = useStoreValue(callStack);
  const [selectedFrameId, setSelectedFrameId] = useState<number | null>(null);

  useEffect(() => {
    if (frames.length > 0) {
      setSelectedFrameId((prev) => (prev === null ? frames[0].id : prev));
    }
  }, [frames]);

  function selectFrame(frame: StackFrame) {
    setSelectedFrameId(frame.id);
    console.log('[CallStack] Selected frame:', frame);
  }

  return (
    <div className="call-stack-panel">
      <div className="header">
        <span className="title">Call Stack</span>
      </div>

      <div className="content">
        {frames.length === 0 ? (
          <div className="empty-state">
            <span className="empty-icon"><IconStack2 size={28} stroke={1.5} /></span>
            <p>No call stack to display</p>
            <p className="hint">Pause execution to view call stack</p>
          </div>
        ) : (
          <div className="stack-list">
            {frames.map((frame, index) => (
              <button
                key={frame.id}
                className={`stack-frame${selectedFrameId === frame.id ? ' selected' : ''}`}
                onClick={() => selectFrame(frame)}
              >
                <div className="frame-header">
                  <span className="frame-index">{index}</span>
                  <span className="frame-name">{frame.name}</span>
                </div>
                <div className="frame-location">
                  {frame.source?.name ? (
                    <>
                      <span className="file-name">{frame.source.name}</span>
                      <span className="position">
                        :{frame.line}:{frame.column}
                      </span>
                    </>
                  ) : (
                    <span className="position">Line {frame.line}</span>
                  )}
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
