'use client';

import { useEffect, useRef } from 'react';
import {
  outputChannelList,
  activeOutputChannel,
  setActiveOutputChannel,
  clearOutputChannel,
} from '../stores/outputChannels';
import { useStoreValue } from '../lib/hooks';
import './OutputPanel.css';

export interface OutputPanelProps {
  visible?: boolean;
}

export default function OutputPanel({ visible = false }: OutputPanelProps) {
  const channels = useStoreValue(outputChannelList);
  const activeOutputChannelId = useStoreValue(activeOutputChannel);
  const outputContainerRef = useRef<HTMLDivElement | null>(null);

  const activeChannelId = activeOutputChannelId ?? channels[0]?.id ?? null;
  const currentChannel =
    channels.find((channel) => channel.id === activeChannelId) ?? null;

  useEffect(() => {
    if (
      channels.length > 0 &&
      (!activeChannelId || !channels.some((channel) => channel.id === activeChannelId))
    ) {
      setActiveOutputChannel(channels[0].id);
    }
  }, [channels, activeChannelId]);

  useEffect(() => {
    if (outputContainerRef.current && currentChannel) {
      outputContainerRef.current.scrollTop = outputContainerRef.current.scrollHeight;
    }
  }, [currentChannel]);

  function handleChannelChange(event: React.ChangeEvent<HTMLSelectElement>) {
    const value = event.target.value;
    if (value && value !== activeChannelId) {
      setActiveOutputChannel(value);
    }
  }

  function handleClear() {
    if (currentChannel) {
      clearOutputChannel(currentChannel.id);
    }
  }

  return (
    <div
      className={`output-panel${visible ? ' visible' : ''}`}
      role="log"
      aria-label="Output"
      aria-live="polite"
    >
      <div className="output-header">
        <select
          className="channel-select"
          value={activeChannelId ?? ''}
          onChange={handleChannelChange}
        >
          {channels.map((channel) => (
            <option key={channel.id} value={channel.id}>
              {channel.id}
            </option>
          ))}
        </select>

        <div className="output-actions">
          <button
            className="output-action"
            onClick={handleClear}
            title="Clear Output"
            disabled={!currentChannel}
          >
            <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
              <path d="M2.146 2.854a.5.5 0 1 1 .708-.708L8 7.293l5.146-5.147a.5.5 0 0 1 .708.708L8.707 8l5.147 5.146a.5.5 0 0 1-.708.708L8 8.707l-5.146 5.147a.5.5 0 0 1-.708-.708L7.293 8 2.146 2.854Z" />
            </svg>
          </button>
        </div>
      </div>

      <div className="output-content" ref={outputContainerRef}>
        {!currentChannel ? (
          <div className="empty-state">
            <p>No output channels</p>
          </div>
        ) : currentChannel.lines.length === 0 ? (
          <div className="empty-state">
            <p>No output yet</p>
          </div>
        ) : (
          currentChannel.lines.map((line, index) => (
            <div key={index} className="output-line">
              <span className="output-message">{line}</span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
