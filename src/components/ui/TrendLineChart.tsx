"use client";

import { formatDateValue } from "@/lib/utils/format";

export interface TrendChartPoint {
  id: string;
  label: string;
  dateValue: string;
  primaryValue: number;
  secondaryValue?: number | null;
  unit: string;
  isCalculated?: boolean;
  isFlagged?: boolean;
}

interface TrendLineChartProps {
  title: string;
  points: TrendChartPoint[];
  unit: string;
  primarySeriesLabel?: string;
  secondarySeriesLabel?: string;
  referenceLow?: number | null;
  referenceHigh?: number | null;
  referenceRangeText?: string | null;
  emptyMessage?: string;
}

/**
 * Responsive, zero-dependency MedPass SVG trend chart.
 * Preserves exact units, plots dual series cleanly (e.g., systolic/diastolic BP),
 * and clearly distinguishes calculated values from directly measured points.
 */
export function TrendLineChart({
  title,
  points,
  unit,
  primarySeriesLabel = "Value",
  secondarySeriesLabel,
  referenceLow = null,
  referenceHigh = null,
  referenceRangeText = null,
  emptyMessage = "Add at least one reading in a comparable unit to view this trend.",
}: TrendLineChartProps) {
  if (points.length === 0) {
    return (
      <div className="rounded-xl border border-border-subtle bg-subtle/40 px-4 py-8 text-center text-[13px] text-secondary">
        {emptyMessage}
      </div>
    );
  }

  const width = 640;
  const height = 220;
  const padLeft = 50;
  const padRight = 24;
  const padTop = 20;
  const padBottom = 36;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const numericValues: number[] = [];
  for (const pt of points) {
    numericValues.push(pt.primaryValue);
    if (pt.secondaryValue !== undefined && pt.secondaryValue !== null) {
      numericValues.push(pt.secondaryValue);
    }
  }
  if (referenceLow !== null) numericValues.push(referenceLow);
  if (referenceHigh !== null) numericValues.push(referenceHigh);

  const rawMin = Math.min(...numericValues);
  const rawMax = Math.max(...numericValues);
  const span = rawMax - rawMin;
  const padding = span > 0 ? span * 0.15 : Math.max(Math.abs(rawMax) * 0.1, 5);
  const yMin = Math.max(0, rawMin - padding);
  const yMax = rawMax + padding;
  const yRange = yMax - yMin || 1;

  const toX = (idx: number): number => {
    if (points.length === 1) {
      return padLeft + plotW / 2;
    }
    return padLeft + (idx / (points.length - 1)) * plotW;
  };

  const toY = (val: number): number => {
    return padTop + plotH - ((val - yMin) / yRange) * plotH;
  };

  const primaryCoords = points.map((pt, idx) => ({
    x: toX(idx),
    y: toY(pt.primaryValue),
    pt,
  }));

  const secondaryCoords = points
    .map((pt, idx) =>
      pt.secondaryValue !== undefined && pt.secondaryValue !== null
        ? {
            x: toX(idx),
            y: toY(pt.secondaryValue),
            val: pt.secondaryValue,
            pt,
          }
        : null
    )
    .filter((item): item is NonNullable<typeof item> => item !== null);

  const primaryPath = primaryCoords
    .map((c, idx) => `${idx === 0 ? "M" : "L"} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
    .join(" ");

  const secondaryPath =
    secondaryCoords.length > 1
      ? secondaryCoords
          .map(
            (c, idx) =>
              `${idx === 0 ? "M" : "L"} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`
          )
          .join(" ")
      : "";

  const refBandTop =
    referenceHigh !== null ? toY(referenceHigh) : referenceLow !== null ? padTop : null;
  const refBandBottom =
    referenceLow !== null
      ? toY(referenceLow)
      : referenceHigh !== null
        ? padTop + plotH
        : null;

  const yTicks = [yMin, yMin + yRange / 2, yMax].map((v) => ({
    value: Math.round(v * 10) / 10,
    y: toY(v),
  }));

  const hasSecondary = secondaryCoords.length > 0 && Boolean(secondarySeriesLabel);
  const hasCalculated = points.some((p) => p.isCalculated);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-secondary">
        <div className="flex flex-wrap items-center gap-4">
          <span className="inline-flex items-center gap-1.5 font-medium text-primary">
            <span className="inline-block h-2.5 w-2.5 rounded-full bg-brand" />
            {primarySeriesLabel} ({unit})
          </span>
          {hasSecondary ? (
            <span className="inline-flex items-center gap-1.5 font-medium text-primary">
              <span className="inline-block h-2.5 w-2.5 rounded-full bg-[#3B82F6]" />
              {secondarySeriesLabel} ({unit})
            </span>
          ) : null}
          {hasCalculated ? (
            <span className="inline-flex items-center gap-1.5 text-muted">
              <span className="inline-block h-2.5 w-2.5 rounded-full border-2 border-brand bg-surface" />
              Calculated value
            </span>
          ) : null}
        </div>
        {referenceRangeText ? (
          <span className="text-muted">Reference: {referenceRangeText}</span>
        ) : referenceLow !== null && referenceHigh !== null ? (
          <span className="text-muted">
            Reference: {referenceLow}–{referenceHigh} {unit}
          </span>
        ) : null}
      </div>

      <div className="w-full overflow-x-auto rounded-lg border border-border-subtle bg-surface p-2">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label={`${title} trend chart in ${unit}`}
          className="h-56 w-full min-w-[440px]"
        >
          {/* Optional Reference Band */}
          {refBandTop !== null &&
          refBandBottom !== null &&
          refBandBottom > refBandTop ? (
            <rect
              x={padLeft}
              y={refBandTop}
              width={plotW}
              height={refBandBottom - refBandTop}
              fill="#DFF5EC"
              opacity={0.55}
            />
          ) : null}

          {/* Horizontal Grid Lines & Y-Axis Labels */}
          {yTicks.map((tick, idx) => (
            <g key={idx}>
              <line
                x1={padLeft}
                y1={tick.y}
                x2={width - padRight}
                y2={tick.y}
                stroke="#E2E8F0"
                strokeDasharray="3 3"
              />
              <text
                x={padLeft - 8}
                y={tick.y + 4}
                textAnchor="end"
                fontSize="11"
                fill="#546067"
              >
                {tick.value}
              </text>
            </g>
          ))}

          {/* Secondary Series (e.g., Diastolic BP) */}
          {secondaryPath ? (
            <path
              d={secondaryPath}
              fill="none"
              stroke="#3B82F6"
              strokeWidth={2}
              strokeDasharray="4 3"
            />
          ) : null}

          {/* Primary Series */}
          {points.length > 1 ? (
            <path
              d={primaryPath}
              fill="none"
              stroke="#004F45"
              strokeWidth={2.5}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ) : null}

          {/* Secondary Data Points */}
          {secondaryCoords.map((c) => (
            <circle
              key={`sec-${c.pt.id}`}
              cx={c.x}
              cy={c.y}
              r={4}
              fill="#FFFFFF"
              stroke="#3B82F6"
              strokeWidth={2}
            >
              <title>{`${secondarySeriesLabel}: ${c.val} ${unit} (${formatDateValue(c.pt.dateValue) ?? c.pt.dateValue})`}</title>
            </circle>
          ))}

          {/* Primary Data Points & X-Axis Labels */}
          {primaryCoords.map((c, idx) => {
            const showXLabel =
              points.length <= 6 ||
              idx === 0 ||
              idx === points.length - 1 ||
              idx % Math.ceil(points.length / 5) === 0;
            const shortDate =
              formatDateValue(c.pt.dateValue) ?? c.pt.dateValue;

            return (
              <g key={c.pt.id}>
                <circle
                  cx={c.x}
                  cy={c.y}
                  r={c.pt.isCalculated ? 5 : 4.5}
                  fill={
                    c.pt.isFlagged
                      ? "#BA1A1A"
                      : c.pt.isCalculated
                        ? "#FFFFFF"
                        : "#004F45"
                  }
                  stroke={c.pt.isFlagged ? "#BA1A1A" : "#004F45"}
                  strokeWidth={2}
                >
                  <title>
                    {`${c.pt.label}: ${c.pt.primaryValue}${
                      c.pt.secondaryValue !== undefined &&
                      c.pt.secondaryValue !== null
                        ? `/${c.pt.secondaryValue}`
                        : ""
                    } ${unit} on ${shortDate}${
                      c.pt.isCalculated ? " (Calculated)" : ""
                    }`}
                  </title>
                </circle>
                {showXLabel ? (
                  <text
                    x={c.x}
                    y={height - 10}
                    textAnchor="middle"
                    fontSize="10.5"
                    fill="#546067"
                  >
                    {shortDate}
                  </text>
                ) : null}
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
