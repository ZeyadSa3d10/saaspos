import { useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { EmptyState, Skeleton } from './Display';
import { cn } from './cn';

/* ───────── Responsive Table ───────── */

export interface Column<T> {
  key: string;
  header: string;
  align?: 'start' | 'end' | 'center';
  render: (row: T) => ReactNode;
}

export function Table<T>({
  columns,
  data,
  rowKey,
  loading,
  emptyTitle = 'No data',
  emptyDescription,
  emptyIcon,
  onRowClick,
  cardsOnMobile = true,
}: {
  columns: Column<T>[];
  data: T[];
  rowKey: (row: T) => string;
  loading?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyIcon?: ReactNode;
  onRowClick?: (row: T) => void;
  cardsOnMobile?: boolean;
}) {
  if (loading) {
    return (
      <div className="ui-table-wrap">
        <table className="ui-table">
          <thead>
            <tr>
              {columns.map((c) => (
                <th key={c.key}>{c.header}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {[0, 1, 2, 3].map((r) => (
              <tr key={r} className="ui-table__skeleton-row">
                {columns.map((c) => (
                  <td key={c.key}>
                    <Skeleton width="75%" height={14} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  if (data.length === 0) {
    return (
      <div className="ui-table__state">
        <EmptyState icon={emptyIcon} title={emptyTitle} description={emptyDescription} />
      </div>
    );
  }

  return (
    <div className="ui-table-wrap">
      <table className={cn('ui-table', cardsOnMobile && 'ui-table--cards')}>
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.key} className={c.align && c.align !== 'start' ? `align-${c.align}` : undefined}>
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.map((row) => (
            <tr
              key={rowKey(row)}
              className={onRowClick ? 'is-clickable' : undefined}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
            >
              {columns.map((c) => (
                <td
                  key={c.key}
                  data-label={c.header}
                  className={c.align && c.align !== 'start' ? `align-${c.align}` : undefined}
                >
                  {c.render(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ───────── Pagination ───────── */

export function Pagination({
  page,
  pageSize,
  total,
  onChange,
  summaryText,
}: {
  page: number;
  pageSize: number;
  total: number;
  onChange: (page: number) => void;
  summaryText?: string;
}) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  if (totalPages <= 1 && !summaryText) return null;

  const pages = Array.from({ length: totalPages }, (_, i) => i + 1).slice(
    Math.max(0, page - 3),
    Math.min(totalPages, page + 2),
  );

  return (
    <div className="ui-pagination">
      <span className="num">{summaryText ?? `${page} / ${totalPages} (${total})`}</span>
      {totalPages > 1 && (
        <div className="ui-pagination__pages">
          <button
            type="button"
            className="ui-pagination__page"
            disabled={page <= 1}
            aria-label="Previous"
            onClick={() => onChange(page - 1)}
          >
            <ChevronLeft size={16} className="icon-dir" />
          </button>
          {pages.map((p) => (
            <button
              key={p}
              type="button"
              className={cn('ui-pagination__page', Math.abs(p - page) > 1 && 'ui-pagination__page--hide-sm')}
              aria-current={p === page ? 'page' : undefined}
              onClick={() => onChange(p)}
            >
              {p}
            </button>
          ))}
          <button
            type="button"
            className="ui-pagination__page"
            disabled={page >= totalPages}
            aria-label="Next"
            onClick={() => onChange(page + 1)}
          >
            <ChevronRight size={16} className="icon-dir" />
          </button>
        </div>
      )}
    </div>
  );
}

/* ───────── Charts (pure SVG, themed, RTL friendly) ───────── */

export interface ChartDatum {
  label: string;
  value: number;
  color?: string;
}

export function SimpleBarChart({
  data,
  height = 200,
  formatValue = (v) => v.toLocaleString('en-US'),
}: {
  data: ChartDatum[];
  height?: number;
  formatValue?: (v: number) => string;
}) {
  const [hover, setHover] = useState<{ i: number; x: number; y: number } | null>(null);
  if (data.length === 0) return null;

  const w = 520;
  const padL = 42;
  const padB = 26;
  const padT = 12;
  const innerW = w - padL - 12;
  const innerH = height - padB - padT;
  const max = Math.max(1, ...data.map((d) => d.value));
  const barSlot = innerW / data.length;
  const barW = Math.min(36, barSlot * 0.56);

  return (
    <div className="ui-chart" dir="ltr">
      <svg viewBox={`0 0 ${w} ${height}`} width="100%" height={height} role="img">
        {[0, 0.25, 0.5, 0.75, 1].map((t) => {
          const y = padT + innerH * (1 - t);
          return (
            <g key={t}>
              <line x1={padL} x2={w - 8} y1={y} y2={y} className="ui-chart__grid" />
              <text x={padL - 6} y={y + 4} textAnchor="end" className="ui-chart__axis-text num">
                {Math.round(max * t)}
              </text>
            </g>
          );
        })}
        {data.map((d, i) => {
          const h = (d.value / max) * innerH;
          const x = padL + i * barSlot + (barSlot - barW) / 2;
          const y = padT + innerH - h;
          return (
            <g key={d.label}>
              <rect
                x={x}
                y={y}
                width={barW}
                height={Math.max(2, h)}
                rx={6}
                fill={d.color ?? 'var(--chart-1)'}
                className="ui-chart__bar"
                onMouseEnter={() => setHover({ i, x: ((x + barW / 2) / w) * 100, y: (y / height) * 100 })}
                onMouseLeave={() => setHover(null)}
              />
              <text x={x + barW / 2} y={height - 6} textAnchor="middle" className="ui-chart__axis-text">
                {d.label}
              </text>
            </g>
          );
        })}
      </svg>
      {hover && (
        <div className="ui-chart__tip" style={{ left: `${hover.x}%`, top: `${hover.y}%` }}>
          <strong>{data[hover.i].label}:</strong> <span className="num">{formatValue(data[hover.i].value)}</span>
        </div>
      )}
    </div>
  );
}

export function SimpleLineChart({
  data,
  height = 200,
  color = 'var(--chart-1)',
}: {
  data: ChartDatum[];
  height?: number;
  color?: string;
}) {
  if (data.length === 0) return null;
  const w = 520;
  const padL = 42;
  const padB = 26;
  const padT = 14;
  const innerW = w - padL - 16;
  const innerH = height - padB - padT;
  const max = Math.max(1, ...data.map((d) => d.value));

  const pts = data.map((d, i) => {
    const x = padL + (data.length === 1 ? innerW / 2 : (i / (data.length - 1)) * innerW);
    const y = padT + innerH - (d.value / max) * innerH;
    return { x, y, ...d };
  });

  const linePath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const areaPath = `${linePath} L${pts[pts.length - 1].x},${padT + innerH} L${pts[0].x},${padT + innerH} Z`;

  return (
    <div className="ui-chart" dir="ltr">
      <svg viewBox={`0 0 ${w} ${height}`} width="100%" height={height} role="img">
        {[0, 0.5, 1].map((t) => {
          const y = padT + innerH * (1 - t);
          return (
            <g key={t}>
              <line x1={padL} x2={w - 8} y1={y} y2={y} className="ui-chart__grid" />
              <text x={padL - 6} y={y + 4} textAnchor="end" className="ui-chart__axis-text num">
                {Math.round(max * t)}
              </text>
            </g>
          );
        })}
        <path d={areaPath} fill={color} opacity={0.12} />
        <path d={linePath} fill="none" stroke={color} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
        {pts.map((p) => (
          <g key={p.label}>
            <circle cx={p.x} cy={p.y} r={4} fill="var(--bg-surface)" stroke={color} strokeWidth={2.5} />
            <text x={p.x} y={height - 6} textAnchor="middle" className="ui-chart__axis-text">
              {p.label}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
}

const CHART_PALETTE = [
  'var(--chart-1)',
  'var(--chart-2)',
  'var(--chart-3)',
  'var(--chart-4)',
  'var(--chart-5)',
  'var(--chart-6)',
];

export function DonutChart({
  data,
  centerValue,
  centerCaption,
  formatValue = (v) => v.toLocaleString('en-US'),
}: {
  data: ChartDatum[];
  centerValue?: string;
  centerCaption?: string;
  formatValue?: (v: number) => string;
}) {
  const total = data.reduce((s, d) => s + Math.max(0, d.value), 0);
  const r = 56;
  const circ = 2 * Math.PI * r;
  let acc = 0;

  return (
    <div className="ui-donut">
      <svg width={156} height={156} viewBox="0 0 156 156" role="img">
        <circle cx={78} cy={78} r={r} fill="none" stroke="var(--bg-sunken)" strokeWidth={18} />
        {total > 0 &&
          data.map((d, i) => {
            const frac = Math.max(0, d.value) / total;
            const dash = frac * circ;
            const offset = -acc * circ;
            acc += frac;
            return (
              <circle
                key={d.label}
                cx={78}
                cy={78}
                r={r}
                fill="none"
                stroke={d.color ?? CHART_PALETTE[i % CHART_PALETTE.length]}
                strokeWidth={18}
                strokeDasharray={`${dash} ${circ - dash}`}
                strokeDashoffset={offset}
                transform="rotate(-90 78 78)"
              />
            );
          })}
        {centerValue && (
          <text x={78} y={76} textAnchor="middle" className="ui-donut__center num">
            {centerValue}
          </text>
        )}
        {centerCaption && (
          <text x={78} y={96} textAnchor="middle" className="ui-donut__caption">
            {centerCaption}
          </text>
        )}
      </svg>
      <div className="ui-donut__list">
        {data.map((d, i) => (
          <div key={d.label} className="ui-donut__row">
            <span
              className="ui-legend__swatch"
              style={{ background: d.color ?? CHART_PALETTE[i % CHART_PALETTE.length] }}
            />
            <span>{d.label}</span>
            <b className="num">{formatValue(d.value)}</b>
          </div>
        ))}
      </div>
    </div>
  );
}
