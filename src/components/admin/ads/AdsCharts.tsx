import React, { useMemo, useState } from 'react';

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

export function toBnDigits(value: string | number): string {
  return String(value).replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d);
}

export function formatAdsCount(value: number, isBn: boolean): string {
  const safe = Number.isFinite(value) ? Math.round(value) : 0;
  const formatted = safe.toLocaleString('en-US');
  return isBn ? toBnDigits(formatted) : formatted;
}

export function formatAdsCurrency(value: number, isBn: boolean): string {
  const safe = Number.isFinite(value) ? Math.round(value) : 0;
  const formatted = safe.toLocaleString('en-US');
  return `৳${isBn ? toBnDigits(formatted) : formatted}`;
}

export function formatAdsPct(value: number | null, isBn: boolean): string {
  if (value === null || !Number.isFinite(value)) return '—';
  const rounded = Number(value.toFixed(1));
  return `${isBn ? toBnDigits(rounded) : rounded}%`;
}

/**
 * Generates strictly integer, evenly spaced Y-axis ticks starting at 0.
 * Never produces decimals (e.g. 0.5, 1.5, 2.5).
 */
export function computeIntegerTicks(maxValue: number, segments = 4): { max: number; ticks: number[] } {
  const safeMax = Math.max(0, Math.ceil(Number.isFinite(maxValue) ? maxValue : 0));
  if (safeMax <= 0) {
    return { max: 4, ticks: [0, 1, 2, 3, 4] };
  }
  if (safeMax <= segments) {
    const ticks: number[] = [];
    for (let i = 0; i <= safeMax; i++) ticks.push(i);
    return { max: safeMax, ticks };
  }
  const rawStep = safeMax / segments;
  const mag = Math.pow(10, Math.floor(Math.log10(Math.max(1, rawStep))));
  const normalized = rawStep / mag;
  let niceUnit = 1;
  if (normalized <= 1) niceUnit = 1;
  else if (normalized <= 2) niceUnit = 2;
  else if (normalized <= 5) niceUnit = 5;
  else niceUnit = 10;

  const step = Math.max(1, Math.ceil(niceUnit * mag));
  const niceMax = Math.ceil(safeMax / step) * step;
  const ticks: number[] = [];
  for (let v = 0; v <= niceMax; v += step) {
    ticks.push(v);
  }
  return { max: niceMax, ticks };
}

/**
 * Smooth Catmull-Rom / monotone cubic spline SVG path builder.
 * Clamps control points inside [minY, maxY] so the curve never dips below 0.
 */
function buildSmoothPath(
  points: Array<{ x: number; y: number }>,
  minY: number,
  maxY: number
): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  const clampY = (y: number) => Math.max(minY, Math.min(maxY, y));

  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];

    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = clampY(p1.y + (p2.y - p0.y) / 6);
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = clampY(p2.y - (p3.y - p1.y) / 6);

    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

export interface SingleAxisPoint {
  key: string;
  label: string;
  value: number;
  compareValue?: number;
}

interface SmoothAreaTrendChartProps {
  data: SingleAxisPoint[];
  isBn: boolean;
  valueLabel: string;
  formatValue?: (n: number) => string;
  showCompare?: boolean;
  compareLabel?: string;
  gradientId?: string;
  xTickStep?: number;
  height?: number;
  emptyLabel?: string;
}

export const SmoothAreaTrendChart: React.FC<SmoothAreaTrendChartProps> = ({
  data,
  isBn,
  valueLabel,
  formatValue,
  showCompare = false,
  compareLabel,
  gradientId = 'ads-teal-area-grad',
  xTickStep = 1,
  height = 236,
  emptyLabel,
}) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const hasPoints = useMemo(
    () => data.some((d) => d.value > 0 || (showCompare && (d.compareValue || 0) > 0)),
    [data, showCompare]
  );

  const rawMax = useMemo(() => {
    let m = 0;
    for (const d of data) {
      if (d.value > m) m = d.value;
      if (showCompare && (d.compareValue || 0) > m) m = d.compareValue || 0;
    }
    return m;
  }, [data, showCompare]);

  const { max: axisMax, ticks } = useMemo(() => computeIntegerTicks(rawMax, 4), [rawMax]);

  const width = 680;
  const padLeft = 42;
  const padRight = 14;
  const padTop = 16;
  const padBottom = 30;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const getX = (i: number) =>
    data.length <= 1 ? padLeft + plotW / 2 : padLeft + (i / (data.length - 1)) * plotW;
  const getY = (val: number) => padTop + plotH - (val / Math.max(1, axisMax)) * plotH;

  const pts = useMemo(
    () => data.map((d, i) => ({ x: getX(i), y: getY(Math.max(0, d.value)) })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data, axisMax, height]
  );

  const comparePts = useMemo(
    () => data.map((d, i) => ({ x: getX(i), y: getY(Math.max(0, d.compareValue || 0)) })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data, axisMax, height]
  );

  const linePath = useMemo(
    () => buildSmoothPath(pts, padTop, padTop + plotH),
    [pts, padTop, plotH]
  );

  const areaPath = useMemo(() => {
    if (!linePath || pts.length === 0) return '';
    const last = pts[pts.length - 1];
    const first = pts[0];
    const baseY = (padTop + plotH).toFixed(1);
    return `${linePath} L ${last.x.toFixed(1)} ${baseY} L ${first.x.toFixed(1)} ${baseY} Z`;
  }, [linePath, pts, padTop, plotH]);

  const comparePath = useMemo(
    () => (showCompare ? buildSmoothPath(comparePts, padTop, padTop + plotH) : ''),
    [showCompare, comparePts, padTop, plotH]
  );

  const fmt = formatValue || ((n: number) => formatAdsCount(n, isBn));
  const hovered = hoverIdx !== null && data[hoverIdx] ? data[hoverIdx] : null;
  const hoveredPt = hoverIdx !== null && pts[hoverIdx] ? pts[hoverIdx] : null;

  if (!hasPoints) {
    return (
      <div
        className="flex items-center justify-center rounded-xl bg-slate-50/70 text-sm font-medium text-slate-400"
        style={{ height }}
      >
        {emptyLabel || (isBn ? 'ডেটা নেই' : 'No data')}
      </div>
    );
  }

  const hitWidth = Math.max(18, plotW / Math.max(1, data.length));

  return (
    <div className="relative w-full select-none">
      {/* Compact dynamic tooltip readout row (single line, no clutter) */}
      <div className="h-5 mb-2 flex items-center justify-between text-xs tabular-nums">
        <span className="font-medium text-slate-500">
          {hovered ? (isBn ? toBnDigits(hovered.label) : hovered.label) : valueLabel}
        </span>
        {hovered ? (
          <div className="flex items-center gap-3 font-semibold">
            <span className="text-[#0F766E]">{fmt(hovered.value)}</span>
            {showCompare && hovered.compareValue !== undefined && (
              <span className="text-slate-400">
                {compareLabel || (isBn ? 'আগে' : 'Prev')}: {fmt(hovered.compareValue)}
              </span>
            )}
          </div>
        ) : showCompare && compareLabel ? (
          <span className="text-slate-400 font-medium">{compareLabel}</span>
        ) : null}
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-[220px] sm:h-[236px] overflow-visible"
        role="img"
        aria-label={valueLabel}
        onMouseLeave={() => setHoverIdx(null)}
      >
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#0F766E" stopOpacity="0.18" />
            <stop offset="100%" stopColor="#0F766E" stopOpacity="0.01" />
          </linearGradient>
        </defs>

        {/* Horizontal hairline gridlines + single left Y-axis integer ticks */}
        {ticks.map((tick) => {
          const y = getY(tick);
          return (
            <g key={tick}>
              <line
                x1={padLeft}
                y1={y}
                x2={width - padRight}
                y2={y}
                stroke={tick === 0 ? '#E2E8F0' : '#F1F5F9'}
                strokeWidth="1"
              />
              <text
                x={padLeft - 10}
                y={y + 4}
                textAnchor="end"
                className="fill-slate-400 text-[11px] font-medium tabular-nums"
              >
                {isBn ? toBnDigits(tick.toLocaleString('en-US')) : tick.toLocaleString('en-US')}
              </text>
            </g>
          );
        })}

        {/* Comparison series (dashed neutral hairline) */}
        {showCompare && comparePath && (
          <path
            d={comparePath}
            fill="none"
            stroke="#CBD5E1"
            strokeWidth="1.5"
            strokeDasharray="4 4"
            strokeLinecap="round"
          />
        )}

        {/* Primary smooth teal area + line */}
        {areaPath && <path d={areaPath} fill={`url(#${gradientId})`} />}
        {linePath && (
          <path
            d={linePath}
            fill="none"
            stroke="#0F766E"
            strokeWidth="2.25"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}

        {/* Active hover hairline & marker */}
        {hoveredPt && (
          <g>
            <line
              x1={hoveredPt.x}
              y1={padTop}
              x2={hoveredPt.x}
              y2={padTop + plotH}
              stroke="#0F766E"
              strokeOpacity="0.22"
              strokeWidth="1"
            />
            <circle
              cx={hoveredPt.x}
              cy={hoveredPt.y}
              r="4.5"
              fill="#0F766E"
              stroke="#FFFFFF"
              strokeWidth="2"
            />
          </g>
        )}

        {/* X-axis ticks + interactive hit strips */}
        {data.map((d, i) => {
          const x = getX(i);
          const showTick =
            data.length <= 8 || i === 0 || i === data.length - 1 || i % xTickStep === 0;
          return (
            <g key={d.key}>
              {showTick && (
                <text
                  x={x}
                  y={height - 6}
                  textAnchor={i === 0 ? 'start' : i === data.length - 1 ? 'end' : 'middle'}
                  className="fill-slate-400 text-[11px] font-medium tabular-nums"
                >
                  {isBn ? toBnDigits(d.label) : d.label}
                </text>
              )}
              <rect
                x={x - hitWidth / 2}
                y={padTop}
                width={hitWidth}
                height={plotH}
                fill="transparent"
                className="cursor-pointer"
                onMouseEnter={() => setHoverIdx(i)}
                onClick={() => setHoverIdx(i)}
              />
            </g>
          );
        })}
      </svg>
    </div>
  );
};

export interface FunnelBarItem {
  key: string;
  label: string;
  count: number;
  conversionPct: number | null;
}

interface CleanFunnelBarsProps {
  steps: FunnelBarItem[];
  isBn: boolean;
  emptyLabel?: string;
}

const FUNNEL_OPACITIES = [1, 0.82, 0.64, 0.48, 0.34];

export const CleanFunnelBars: React.FC<CleanFunnelBarsProps> = ({
  steps,
  isBn,
  emptyLabel,
}) => {
  const maxCount = Math.max(0, ...steps.map((s) => s.count));

  if (maxCount === 0) {
    return (
      <div className="flex h-[220px] items-center justify-center rounded-xl bg-slate-50/70 text-sm font-medium text-slate-400">
        {emptyLabel || (isBn ? 'ডেটা নেই' : 'No data')}
      </div>
    );
  }

  return (
    <div className="space-y-3.5 py-1">
      {steps.map((step, idx) => {
        const widthPct =
          step.count > 0 ? Math.max(5, Math.min(100, (step.count / maxCount) * 100)) : 0;
        const opacity = FUNNEL_OPACITIES[idx] ?? 0.3;
        return (
          <div key={step.key} className="space-y-1.5">
            <div className="flex items-baseline justify-between gap-3 text-[13px]">
              <span className="font-medium text-slate-700 truncate">{step.label}</span>
              <span className="flex items-baseline gap-2.5 tabular-nums shrink-0">
                <span className="font-semibold text-slate-900">
                  {formatAdsCount(step.count, isBn)}
                </span>
                {idx > 0 && step.conversionPct !== null && (
                  <span className="text-xs font-medium text-slate-400 min-w-[40px] text-right">
                    {formatAdsPct(step.conversionPct, isBn)}
                  </span>
                )}
              </span>
            </div>
            <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{
                  width: `${widthPct}%`,
                  backgroundColor: '#0F766E',
                  opacity,
                }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
};

interface ChannelSparklineProps {
  values: number[];
  stroke?: string;
}

export const ChannelSparkline: React.FC<ChannelSparklineProps> = ({
  values,
  stroke = '#0F766E',
}) => {
  const w = 72;
  const h = 24;
  const pad = 2;
  const max = Math.max(1, ...values);
  const hasAny = values.some((v) => v > 0);

  if (!hasAny || values.length < 2) {
    return (
      <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true" className="shrink-0">
        <line
          x1={pad}
          y1={h - pad - 1}
          x2={w - pad}
          y2={h - pad - 1}
          stroke="#E2E8F0"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  const pts = values.map((v, i) => ({
    x: pad + (i / (values.length - 1)) * (w - pad * 2),
    y: pad + (h - pad * 2) - (v / max) * (h - pad * 2),
  }));
  const path = buildSmoothPath(pts, pad, h - pad);

  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true" className="shrink-0">
      <path
        d={path}
        fill="none"
        stroke={stroke}
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
};
