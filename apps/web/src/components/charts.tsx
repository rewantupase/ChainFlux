import { type PointerEvent, useEffect, useId, useRef, useState } from "react";

export interface Series {
  name: string;
  color: string;
  /** null leaves a gap, so history and forecast can share one axis. */
  values: (number | null)[];
  /** Fade a tint of the colour below the line. */
  area?: boolean;
}

/** Round tick values from `min` that reach `highest` in at most five steps. */
export function axisTicks(min: number, highest: number): number[] {
  const span = highest - min || 1;
  const base = 10 ** Math.floor(Math.log10(span / 5));
  const step = ([1, 2, 5, 10].find((s) => s * base * 5 >= span * 0.9999) ?? 10) * base;
  const count = Math.ceil(span / step - 1e-6);
  return Array.from({ length: count + 1 }, (_, i) => min + i * step);
}

/** Smooth path through the points that never overshoots them (monotone cubic). */
export function curvePath(points: [number, number][]): string {
  const first = points[0];
  if (!first) {
    return "";
  }
  const slopes = points.slice(1).map(([x, y], i) => {
    const [px, py] = points[i] as [number, number];
    return (y - py) / (x - px);
  });
  const tangents = points.map((_, i) => {
    const before = slopes[i - 1];
    const after = slopes[i];
    if (before === undefined || after === undefined) {
      return before ?? after ?? 0;
    }
    return before * after <= 0 ? 0 : (2 * before * after) / (before + after);
  });
  let path = `M${first[0].toFixed(1)} ${first[1].toFixed(1)}`;
  for (let i = 1; i < points.length; i++) {
    const [x0, y0] = points[i - 1] as [number, number];
    const [x1, y1] = points[i] as [number, number];
    const third = (x1 - x0) / 3;
    const c0 = y0 + third * (tangents[i - 1] ?? 0);
    const c1 = y1 - third * (tangents[i] ?? 0);
    path += `C${[x0 + third, c0, x1 - third, c1, x1, y1].map((n) => n.toFixed(1)).join(" ")}`;
  }
  return path;
}

function linePath(points: ([number, number] | null)[]): string {
  let path = "";
  let pen = false;
  for (const point of points) {
    if (point) {
      path += `${pen ? "L" : "M"}${point[0].toFixed(1)} ${point[1].toFixed(1)}`;
    }
    pen = point !== null;
  }
  return path;
}

/** Line chart with an optional range band, a crosshair, arrow keys and a table view. */
export function LineChart({
  label,
  labels,
  series,
  band,
  shade,
  format,
  axis = format,
  max,
  min = 0,
  height = 220,
}: {
  label: string;
  labels: string[];
  series: Series[];
  band?: { name: string; low: (number | null)[]; high: (number | null)[] };
  /** Highlighted span of the horizontal axis, as inclusive indices. */
  shade?: { from: number; to: number; name: string };
  format: (value: number) => string;
  axis?: (value: number) => string;
  max?: number;
  min?: number;
  height?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const gradient = useId();
  const [width, setWidth] = useState(340);
  const [active, setActive] = useState<number | null>(null);

  useEffect(() => {
    const element = ref.current;
    if (!element) {
      return;
    }
    const observer = new ResizeObserver(() => setWidth(element.clientWidth || 340));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const everything = [...series.flatMap((s) => s.values), ...(band?.high ?? [])].filter(
    (value): value is number => value !== null,
  );
  const ticks = axisTicks(min, max ?? Math.max(...everything));
  const top = ticks.at(-1) ?? 1;
  const left = 48;
  const right = 10;
  const bottom = 26;
  const headroom = 10;
  const count = labels.length;
  const x = (index: number) => left + (index / Math.max(count - 1, 1)) * (width - left - right);
  const y = (value: number) =>
    headroom + (1 - (value - min) / (top - min)) * (height - headroom - bottom);
  const place = (values: (number | null)[]) =>
    values.map((v, i): [number, number] | null => (v === null ? null : [x(i), y(v)]));

  const labelCount = width < 480 ? 3 : 6;
  const marks = Array.from({ length: labelCount }, (_, i) =>
    Math.round((i * (count - 1)) / (labelCount - 1)),
  );
  const shortLabel = (text: string) => text.replace(/ \d{4}$/, "");

  const point = (event: PointerEvent) => {
    const box = ref.current?.getBoundingClientRect();
    if (box) {
      const share = (event.clientX - box.left - left) / (width - left - right);
      setActive(Math.min(count - 1, Math.max(0, Math.round(share * (count - 1)))));
    }
  };

  let bandPath = "";
  if (band) {
    const upper = place(band.high).filter((p) => p !== null);
    const lower = place(band.low)
      .filter((p) => p !== null)
      .reverse();
    bandPath = `${linePath([...upper, ...lower])}Z`;
  }

  const readout = (index: number) =>
    series
      .map((s) => ({ ...s, value: s.values[index] }))
      .filter((s): s is typeof s & { value: number } => typeof s.value === "number");

  return (
    <div>
      <div
        ref={ref}
        className="chart"
        role="application"
        aria-roledescription="chart"
        aria-label={`${label}. Use the left and right arrow keys to read values.`}
        tabIndex={0}
        onPointerMove={point}
        onPointerDown={point}
        onPointerLeave={() => setActive(null)}
        onBlur={() => setActive(null)}
        onKeyDown={(event) => {
          if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
            event.preventDefault();
            const step = event.key === "ArrowRight" ? 1 : -1;
            setActive((now) =>
              now === null ? count - 1 : Math.min(count - 1, Math.max(0, now + step)),
            );
          }
        }}
      >
        <svg height={height} aria-hidden="true">
          {shade ? (
            <>
              <rect
                x={x(shade.from)}
                y={headroom}
                width={x(shade.to) - x(shade.from)}
                height={height - headroom - bottom}
                fill="var(--fill)"
              />
              <text x={x(shade.from) + 6} y={height - bottom - 8}>
                {shade.name}
              </text>
            </>
          ) : null}
          {ticks.map((tick) => (
            <g key={tick}>
              <line x1={left} x2={width - right} y1={y(tick)} y2={y(tick)} stroke="var(--grid)" />
              <text x={left - 8} y={y(tick) + 4} textAnchor="end">
                {axis(tick)}
              </text>
            </g>
          ))}
          {marks.map((mark, i) => (
            <text
              key={mark}
              x={x(mark)}
              y={height - 6}
              textAnchor={i === 0 ? "start" : i === marks.length - 1 ? "end" : "middle"}
            >
              {shortLabel(labels[mark] ?? "")}
            </text>
          ))}
          {bandPath ? <path d={bandPath} fill="var(--chart-2)" opacity={0.16} /> : null}
          {series
            .filter((s) => s.area)
            .map((s, index) => {
              const points = place(s.values).filter((p) => p !== null);
              const floor = height - bottom;
              return (
                <g key={s.name}>
                  <linearGradient id={`${gradient}-${index}`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0" stopColor={s.color} stopOpacity={0.17} />
                    <stop offset="1" stopColor={s.color} stopOpacity={0} />
                  </linearGradient>
                  <path
                    d={`${curvePath(points)}L${points.at(-1)?.[0]} ${floor}L${points[0]?.[0]} ${floor}Z`}
                    fill={`url(#${gradient}-${index})`}
                  />
                </g>
              );
            })}
          {series.map((s) => (
            <path
              key={s.name}
              className="line"
              pathLength={1}
              d={curvePath(place(s.values).filter((p) => p !== null))}
              fill="none"
              stroke={s.color}
              strokeWidth={2.2}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ))}
          {active !== null ? (
            <>
              <line
                x1={x(active)}
                x2={x(active)}
                y1={headroom}
                y2={height - bottom}
                stroke="var(--ink-2)"
              />
              {readout(active).map((s) => (
                <circle
                  key={s.name}
                  cx={x(active)}
                  cy={y(s.value)}
                  r={5}
                  fill={s.color}
                  stroke="var(--card-solid)"
                  strokeWidth={2}
                />
              ))}
            </>
          ) : null}
        </svg>
        {active !== null ? (
          <div
            className="tooltip"
            role="status"
            style={
              x(active) > width / 2 ? { right: width - x(active) + 12 } : { left: x(active) + 12 }
            }
          >
            <strong>{labels[active]}</strong>
            {readout(active).map((s) => (
              <div key={s.name} className="flex items-center gap-2">
                <i className="dot" style={{ background: s.color }} />
                <span className="dim flex-1">{s.name}</span>
                <span className="num font-semibold">{format(s.value)}</span>
              </div>
            ))}
            {band && band.low[active] != null && band.high[active] != null ? (
              <div className="dim">
                {band.name}: {format(band.low[active])} to {format(band.high[active])}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
      <div className="legend">
        {series.map((s) => (
          <span key={s.name}>
            <i style={{ background: s.color }} />
            {s.name}
          </span>
        ))}
        {band ? (
          <span>
            <i style={{ background: "var(--chart-2)", opacity: 0.3, height: 10 }} />
            {band.name}
          </span>
        ) : null}
      </div>
      <details className="numbers">
        <summary>Show as table</summary>
        <div tabIndex={0} role="region" aria-label={`${label}, table`}>
          <table>
            <thead>
              <tr>
                <th>Week</th>
                {series.map((s) => (
                  <th key={s.name}>{s.name}</th>
                ))}
                {band ? <th>{band.name}</th> : null}
              </tr>
            </thead>
            <tbody>
              {labels.map((text, index) => (
                <tr key={text}>
                  <td>{text}</td>
                  {series.map((s) => {
                    const value = s.values[index];
                    return <td key={s.name}>{value == null ? "" : format(value)}</td>;
                  })}
                  {band ? (
                    <td>
                      {band.low[index] != null && band.high[index] != null
                        ? `${format(band.low[index])} to ${format(band.high[index])}`
                        : ""}
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}

export function Spark({ values }: { values: number[] }) {
  const high = Math.max(...values);
  const low = Math.min(...values);
  const points = values.map((value, index): [number, number] => [
    2 + (index / (values.length - 1)) * 68,
    26 - ((value - low) / (high - low || 1)) * 22,
  ]);
  return (
    <svg className="spark" viewBox="0 0 72 30" aria-hidden="true">
      <path
        d={curvePath(points)}
        fill="none"
        stroke="var(--chart-1)"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function Bar({ share, color = "var(--chart-2)" }: { share: number; color?: string }) {
  return (
    <div className="bar" aria-hidden="true">
      <i style={{ width: `${Math.min(100, Math.max(0, share * 100))}%`, background: color }} />
    </div>
  );
}
