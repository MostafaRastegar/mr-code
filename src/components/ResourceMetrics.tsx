'use client';
import { invoke } from '../lib/tauri';

import { useEffect, useRef, useState } from 'react';

import { IconX } from '@tabler/icons-react';
import { Chart, registerables } from 'chart.js';
import './ResourceMetrics.css';

Chart.register(...registerables);

interface ProcessMetrics {
  cpu_percent: number;
  memory_mb: number;
  pid: number;
}

interface SystemMetrics {
  total_cpu_percent: number;
  total_memory_mb: number;
  used_memory_mb: number;
  cpu_count: number;
}

interface ResourceMetricsData {
  timestamp: number;
  main_process: ProcessMetrics;
  extension_host: ProcessMetrics | null;
  system: SystemMetrics;
}

export interface ResourceMetricsProps {
  visible: boolean;
  onVisibleChange?: (visible: boolean) => void;
}

const maxDataPoints = 60;

export default function ResourceMetrics({ visible, onVisibleChange }: ResourceMetricsProps) {
  const [metrics, setMetrics] = useState<ResourceMetricsData | null>(null);

  const cpuChartRef = useRef<Chart | null>(null);
  const memoryChartRef = useRef<Chart | null>(null);
  const cpuCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const memoryCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const cpuDataRef = useRef({
    labels: [] as string[],
    mainProcess: [] as number[],
    extHost: [] as number[],
    system: [] as number[],
  });
  const memoryDataRef = useRef({
    labels: [] as string[],
    mainProcess: [] as number[],
    extHost: [] as number[],
    systemUsed: [] as number[],
  });

  const onVisibleChangeRef = useRef(onVisibleChange);
  onVisibleChangeRef.current = onVisibleChange;

  function updateCharts(data: ResourceMetricsData) {
    const cpuData = cpuDataRef.current;
    const memoryData = memoryDataRef.current;
    const timestamp = new Date(data.timestamp).toLocaleTimeString();

    cpuData.labels.push(timestamp);
    cpuData.mainProcess.push(data.main_process.cpu_percent);
    cpuData.extHost.push(data.extension_host?.cpu_percent || 0);
    cpuData.system.push(data.system.total_cpu_percent);

    memoryData.labels.push(timestamp);
    memoryData.mainProcess.push(data.main_process.memory_mb);
    memoryData.extHost.push(data.extension_host?.memory_mb || 0);
    memoryData.systemUsed.push(data.system.used_memory_mb);

    if (cpuData.labels.length > maxDataPoints) {
      cpuData.labels.shift();
      cpuData.mainProcess.shift();
      cpuData.extHost.shift();
      cpuData.system.shift();

      memoryData.labels.shift();
      memoryData.mainProcess.shift();
      memoryData.extHost.shift();
      memoryData.systemUsed.shift();
    }

    if (cpuChartRef.current) {
      cpuChartRef.current.data.labels = cpuData.labels;
      cpuChartRef.current.data.datasets[0].data = cpuData.mainProcess;
      cpuChartRef.current.data.datasets[1].data = cpuData.extHost;
      cpuChartRef.current.data.datasets[2].data = cpuData.system;
      cpuChartRef.current.update('none');
    }

    if (memoryChartRef.current) {
      memoryChartRef.current.data.labels = memoryData.labels;
      memoryChartRef.current.data.datasets[0].data = memoryData.mainProcess;
      memoryChartRef.current.data.datasets[1].data = memoryData.extHost;
      memoryChartRef.current.data.datasets[2].data = memoryData.systemUsed;
      memoryChartRef.current.update('none');
    }
  }

  async function fetchMetrics() {
    try {
      console.log('Fetching metrics...');
      const result = await invoke<ResourceMetricsData>('get_resource_metrics');
      console.log('Received metrics:', result);
      setMetrics(result);
      updateCharts(result);
    } catch (error) {
      console.error('Failed to fetch metrics:', error);
    }
  }

  function initCharts() {
    if (cpuCanvasRef.current && !cpuChartRef.current) {
      cpuChartRef.current = new Chart(cpuCanvasRef.current, {
        type: 'line',
        data: {
          labels: [],
          datasets: [
            {
              label: 'Main Process CPU %',
              data: [],
              borderColor: '#3b82f6',
              backgroundColor: 'rgba(59, 130, 246, 0.1)',
              tension: 0.4,
            },
            {
              label: 'Extension Host CPU %',
              data: [],
              borderColor: '#10b981',
              backgroundColor: 'rgba(16, 185, 129, 0.1)',
              tension: 0.4,
            },
            {
              label: 'System CPU %',
              data: [],
              borderColor: '#f59e0b',
              backgroundColor: 'rgba(245, 158, 11, 0.1)',
              tension: 0.4,
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: false,
          scales: {
            y: {
              beginAtZero: true,
              max: 100,
              ticks: { color: '#9ca3af' },
              grid: { color: '#374151' },
            },
            x: {
              ticks: { color: '#9ca3af', maxRotation: 0 },
              grid: { color: '#374151' },
            },
          },
          plugins: {
            legend: {
              labels: { color: '#d1d5db' },
            },
          },
        },
      });
    }

    if (memoryCanvasRef.current && !memoryChartRef.current) {
      memoryChartRef.current = new Chart(memoryCanvasRef.current, {
        type: 'line',
        data: {
          labels: [],
          datasets: [
            {
              label: 'Main Process Memory (MB)',
              data: [],
              borderColor: '#3b82f6',
              backgroundColor: 'rgba(59, 130, 246, 0.1)',
              tension: 0.4,
            },
            {
              label: 'Extension Host Memory (MB)',
              data: [],
              borderColor: '#10b981',
              backgroundColor: 'rgba(16, 185, 129, 0.1)',
              tension: 0.4,
            },
            {
              label: 'System Used Memory (MB)',
              data: [],
              borderColor: '#f59e0b',
              backgroundColor: 'rgba(245, 158, 11, 0.1)',
              tension: 0.4,
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: false,
          scales: {
            y: {
              beginAtZero: true,
              ticks: { color: '#9ca3af' },
              grid: { color: '#374151' },
            },
            x: {
              ticks: { color: '#9ca3af', maxRotation: 0 },
              grid: { color: '#374151' },
            },
          },
          plugins: {
            legend: {
              labels: { color: '#d1d5db' },
            },
          },
        },
      });
    }
  }

  function close() {
    onVisibleChangeRef.current?.(false);
  }

  useEffect(() => {
    const handleKeydown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && visible) {
        close();
      }
    };
    window.addEventListener('keydown', handleKeydown);
    return () => window.removeEventListener('keydown', handleKeydown);
  }, [visible]);

  useEffect(() => {
    if (!visible) return;

    void fetchMetrics();
    const updateInterval = window.setInterval(fetchMetrics, 1000);

    return () => {
      window.clearInterval(updateInterval);
      if (cpuChartRef.current) {
        cpuChartRef.current.destroy();
        cpuChartRef.current = null;
      }
      if (memoryChartRef.current) {
        memoryChartRef.current.destroy();
        memoryChartRef.current = null;
      }
    };
  }, [visible]);

  const hasMetrics = metrics !== null;

  useEffect(() => {
    if (!visible || !hasMetrics) return;
    initCharts();
  }, [visible, hasMetrics]);

  function handleOverlayClick(event: React.MouseEvent<HTMLDivElement>) {
    if (event.target === event.currentTarget) {
      close();
    }
  }

  if (!visible) return null;

  return (
    <div className="metrics-overlay" onClick={handleOverlayClick} role="presentation" tabIndex={-1}>
      <div className="metrics-modal" role="dialog" aria-modal="true" aria-label="Resource metrics">
        <div className="metrics-header">
          <h2>Resource Metrics</h2>
          <button className="close-btn" onClick={close}>
            <IconX size={20} />
          </button>
        </div>

        <div className="metrics-content">
          {metrics ? (
            <>
              <div className="metrics-summary">
                <div className="metric-card">
                  <h3>Main Process</h3>
                  <p>CPU: {metrics.main_process.cpu_percent.toFixed(1)}%</p>
                  <p>Memory: {metrics.main_process.memory_mb.toFixed(1)} MB</p>
                  <p className="pid">PID: {metrics.main_process.pid}</p>
                </div>

                {metrics.extension_host && (
                  <div className="metric-card">
                    <h3>Extension Host</h3>
                    <p>CPU: {metrics.extension_host.cpu_percent.toFixed(1)}%</p>
                    <p>Memory: {metrics.extension_host.memory_mb.toFixed(1)} MB</p>
                    <p className="pid">PID: {metrics.extension_host.pid}</p>
                  </div>
                )}

                <div className="metric-card">
                  <h3>System</h3>
                  <p>CPU: {metrics.system.total_cpu_percent.toFixed(1)}%</p>
                  <p>
                    Memory: {metrics.system.used_memory_mb.toFixed(0)} /{' '}
                    {metrics.system.total_memory_mb.toFixed(0)} MB
                  </p>
                  <p className="pid">{metrics.system.cpu_count} CPUs</p>
                </div>
              </div>

              <div className="charts">
                <div className="chart-container">
                  <h3>CPU Usage</h3>
                  <canvas ref={cpuCanvasRef}></canvas>
                </div>

                <div className="chart-container">
                  <h3>Memory Usage</h3>
                  <canvas ref={memoryCanvasRef}></canvas>
                </div>
              </div>
            </>
          ) : (
            <p className="loading">Loading metrics...</p>
          )}
        </div>
      </div>
    </div>
  );
}
