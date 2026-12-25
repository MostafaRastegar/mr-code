import type { Engine } from '../../../shared/types';

const LABELS: Record<Engine, string> = {
  postgres: 'PG',
  sqlite: 'SQ',
  redis: 'RD',
  clickhouse: 'CH',
};

export function EngineTag({ engine }: { engine: Engine }) {
  return <span className={`engine-tag ${engine}`}>{LABELS[engine] || engine.slice(0, 2).toUpperCase()}</span>;
}
