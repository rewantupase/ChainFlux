import { type ReactNode, useLayoutEffect, useRef, useState } from "react";

/** Outline of a rounded panel whose top edge dips around a tab strip. */
export function notchPath(width: number, height: number, tab: number, depth: number): string {
  const r = 28;
  const c = 20;
  const left = (width - tab) / 2;
  const right = left + tab;
  return [
    `M${r} 0H${left - c}`,
    `Q${left} 0 ${left} ${c}V${depth - c}`,
    `Q${left} ${depth} ${left + c} ${depth}H${right - c}`,
    `Q${right} ${depth} ${right} ${depth - c}V${c}`,
    `Q${right} 0 ${right + c} 0H${width - r}`,
    `Q${width} 0 ${width} ${r}V${height - r}`,
    `Q${width} ${height} ${width - r} ${height}H${r}`,
    `Q0 ${height} 0 ${height - r}V${r}Q0 0 ${r} 0Z`,
  ].join("");
}

export function NotchPanel({ tabs, children }: { tabs: ReactNode; children: ReactNode }) {
  const panel = useRef<HTMLDivElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const [path, setPath] = useState("");

  useLayoutEffect(() => {
    const box = panel.current;
    const tab = strip.current;
    if (!box || !tab) {
      return;
    }
    const draw = () =>
      setPath(notchPath(box.offsetWidth, box.offsetHeight, tab.offsetWidth + 20, tab.offsetHeight + 10));
    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(box);
    observer.observe(tab);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={panel} className="notch">
      <svg aria-hidden="true">
        <path d={path} fill="#0c0c0f" />
      </svg>
      <div ref={strip} className="tabs">
        {tabs}
      </div>
      {children}
    </div>
  );
}
