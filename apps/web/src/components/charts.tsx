import { type PointerEvent, useEffect, useRef, useState } from "react";

export interface Series {
  name: string;
  color: string;
  /** null leaves a gap, so history and forecast can share one axis. */
  values: (number | null)[];
}

/** Round tick values from `min` that reach `highest` in at most five steps. */
export function axisTicks(min: number, highest: number): number[] {
  const span = highest - min || 1;
  const base = 10 ** Math.floor(Math.log10(span / 5));
  const step = ([1, 2, 5, 10].find((s) => s * base * 5 >= span * 0.9999) ?? 10) * base;
  const count = Math.ceil(span / step - 1e-6);
  return Array.from({ length: count + 1 }, (_, i) => min + i * step);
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
          {series.map((s) => (
            <path
              key={s.name}
              d={linePath(place(s.values))}
              fill="none"
              stroke={s.color}
              strokeWidth={2}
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
                  stroke="var(--card)"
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
        d={linePath(points)}
        fill="none"
        stroke="var(--chart-1)"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function Bar({ share, color = "var(--chart-1)" }: { share: number; color?: string }) {
  return (
    <div className="bar" aria-hidden="true">
      <i style={{ width: `${Math.min(100, Math.max(0, share * 100))}%`, background: color }} />
    </div>
  );
}
