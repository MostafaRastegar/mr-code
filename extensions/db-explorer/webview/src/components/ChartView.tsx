import { useEffect, useRef } from 'react';
import { Chart, registerables, type ChartConfiguration } from 'chart.js';
import type { JsonValue } from '../../../shared/types';
import { formatCellValue } from '../lib/format';

Chart.register(...registerables);

export type ChartKind = 'bar' | 'line' | 'pie' | 'doughnut';

interface ChartViewProps {
  labels: JsonValue[];
  values: JsonValue[];
  chartType: ChartKind;
  label?: string;
  height?: number;
}

const PALETTE = ['#4e9af1', '#f28b82', '#fbbc04', '#34a853', '#a142f4', '#24c1e0', '#ff8a65', '#7cb342', '#ba68c8', '#90a4ae'];

export function ChartView({ labels, values, chartType, label = 'Value', height = 240 }: ChartViewProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const styles = getComputedStyle(document.body);
    const textColor = styles.getPropertyValue('--db-fg').trim() || '#cccccc';
    const borderColor = styles.getPropertyValue('--db-border').trim() || '#3c3c3c';
    const numericValues = values.map((value) => {
      const parsed = typeof value === 'number' ? value : Number(value);
      return Number.isFinite(parsed) ? parsed : 0;
    });
    const isCircular = chartType === 'pie' || chartType === 'doughnut';
    const config: ChartConfiguration = {
      type: chartType,
      data: {
        labels: labels.map((item) => formatCellValue(item)),
        datasets: [
          {
            label,
            data: numericValues,
            backgroundColor: isCircular ? PALETTE : 'rgba(78, 154, 241, 0.65)',
            borderColor: isCircular ? undefined : '#4e9af1',
            borderWidth: isCircular ? 1 : 1.5,
            fill: chartType === 'line' ? false : undefined,
            tension: 0.25,
            pointRadius: labels.length > 60 ? 0 : 3,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 250 },
        plugins: {
          legend: {
            display: isCircular,
            labels: { color: textColor, boxWidth: 12, font: { size: 11 } },
          },
          tooltip: { enabled: true },
        },
        scales: isCircular
          ? undefined
          : {
              x: {
                ticks: { color: textColor, maxRotation: 45, autoSkip: true, font: { size: 10 } },
                grid: { color: borderColor },
              },
              y: {
                beginAtZero: chartType === 'bar',
                ticks: { color: textColor, font: { size: 10 } },
                grid: { color: borderColor },
              },
            },
      },
    };
    const chart = new Chart(canvas, config);
    return () => chart.destroy();
  }, [labels, values, chartType, label]);

  return (
    <div className="chart-view" style={{ height }}>
      <canvas ref={canvasRef} />
    </div>
  );
}
