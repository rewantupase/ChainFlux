import type { LucideIcon } from "lucide-react";
import {
  Battery,
  ChevronRight,
  Fan,
  Headphones,
  Laptop,
  Package,
  Router,
  Smartphone,
  Tv,
  Watch,
  X,
} from "lucide-react";
import {
  type CSSProperties,
  type PointerEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";

import type { ApiState } from "../api/useApi";

export function Group({
  title,
  action,
  footer,
  children,
}: {
  title?: string;
  action?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="group">
      {title ? (
        <header>
          <h2>{title}</h2>
          {action}
        </header>
      ) : null}
      {children}
      {footer ? <footer>{footer}</footer> : null}
    </section>
  );
}

export function Tile({ icon: Icon, tint }: { icon: LucideIcon; tint?: string }) {
  return (
    <span className="tile" data-tint={tint} aria-hidden="true">
      <Icon size={19} strokeWidth={1.9} />
    </span>
  );
}

const categoryIcons: Record<string, LucideIcon> = {
  Phones: Smartphone,
  Computing: Laptop,
  Television: Tv,
  Audio: Headphones,
  Wearables: Watch,
  Accessories: Battery,
  Networking: Router,
  Home: Fan,
};

export function ProductIcon({ category, size }: { category: string; size: number }) {
  const Icon = categoryIcons[category] ?? Package;
  return <Icon size={size} strokeWidth={2} aria-hidden="true" />;
}

export function ProductTile({ category }: { category: string }) {
  return <Tile icon={categoryIcons[category] ?? Package} />;
}

export function Row({
  icon,
  title,
  detail,
  end,
  onClick,
}: {
  icon?: ReactNode;
  title: ReactNode;
  detail?: ReactNode;
  end?: ReactNode;
  onClick?: () => void;
}) {
  const inner = (
    <>
      {icon}
      <span className="main">
        <span className="title">{title}</span>
        {detail ? <span className="detail">{detail}</span> : null}
      </span>
      {end ? <span className="end num">{end}</span> : null}
      {onClick ? <ChevronRight className="chevron" size={18} aria-hidden="true" /> : null}
    </>
  );
  return onClick ? (
    <button type="button" className="row" onClick={onClick}>
      {inner}
    </button>
  ) : (
    <div className="row">{inner}</div>
  );
}

export function Metric({
  label,
  value,
  note,
  viz,
  onClick,
}: {
  label: string;
  value: string;
  note: ReactNode;
  viz?: ReactNode;
  onClick?: () => void;
}) {
  const inner = (
    <>
      <small>{label}</small>
      <span className="value">{value}</span>
      <small>{note}</small>
      {viz ? (
        <span className="viz" aria-hidden="true">
          {viz}
        </span>
      ) : null}
    </>
  );
  return onClick ? (
    <button type="button" className="card metric" onClick={onClick}>
      {inner}
    </button>
  ) : (
    <div className="card metric">{inner}</div>
  );
}

export function Segmented<T extends string | number>({
  label,
  hideLabel,
  options,
  value,
  onChange,
}: {
  label: string;
  hideLabel?: boolean;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  const name = useId();
  const index = options.findIndex((option) => option.value === value);
  return (
    <div className="control" role="radiogroup" aria-label={label}>
      {hideLabel ? null : <span aria-hidden="true">{label}</span>}
      <div
        className="segmented"
        style={{ "--count": options.length, "--index": Math.max(index, 0) } as CSSProperties}
      >
        <i className="thumb" />
        {options.map((option) => (
          <label key={option.value}>
            <input
              type="radio"
              name={name}
              checked={option.value === value}
              onChange={() => onChange(option.value)}
            />
            <span>{option.label}</span>
          </label>
        ))}
      </div>
    </div>
  );
}

export function Badge({
  tone,
  children,
}: {
  tone?: "red" | "orange" | "green";
  children: ReactNode;
}) {
  return (
    <span className="badge" data-tone={tone}>
      {children}
    </span>
  );
}

/** A bottom sheet on phones and a centred card on larger screens. */
export function Sheet({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const drag = useRef<number | null>(null);
  const [closing, setClosing] = useState(false);
  const headingId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) {
      dialog.showModal();
    }
  }, []);

  const close = useCallback(() => setClosing(true), []);

  useEffect(() => {
    if (!closing) {
      return;
    }
    const dialog = ref.current;
    if (dialog) {
      dialog.style.transform = "";
    }
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = setTimeout(
      () => {
        dialog?.close(); // returns focus to the control that opened the sheet
        onClose();
      },
      reduced ? 0 : 240,
    );
    return () => clearTimeout(timer);
  }, [closing, onClose]);

  const move = (event: PointerEvent) => {
    if (drag.current !== null && ref.current) {
      const offset = Math.max(0, event.clientY - drag.current);
      ref.current.style.transform = `translateY(${offset}px)`;
    }
  };
  const release = (event: PointerEvent) => {
    if (drag.current === null || !ref.current) {
      return;
    }
    const offset = event.clientY - drag.current;
    drag.current = null;
    if (offset > 90) {
      close();
    } else {
      ref.current.style.transform = "";
    }
  };

  return (
    <dialog
      ref={ref}
      className={`sheet${closing ? " closing" : ""}`}
      aria-labelledby={headingId}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onClick={(event) => event.target === ref.current && close()}
    >
      <div
        className="grip"
        onPointerDown={(event) => {
          if (!(event.target as Element).closest("button")) {
            drag.current = event.clientY;
            event.currentTarget.setPointerCapture(event.pointerId);
          }
        }}
        onPointerMove={move}
        onPointerUp={release}
        onPointerCancel={release}
      >
        <div>
          <h2 id={headingId}>{title}</h2>
          <button type="button" className="close" aria-label="Close" onClick={close}>
            <X size={16} strokeWidth={3} aria-hidden="true" />
          </button>
        </div>
      </div>
      <div className="body">{children}</div>
    </dialog>
  );
}

/** Shows a skeleton, an error with a retry, or the loaded content. */
export function Loaded<T>({
  state,
  height = 320,
  children,
}: {
  state: ApiState<T>;
  height?: number;
  children: (data: T) => ReactNode;
}) {
  if (state.error) {
    return (
      <div className="card pad" role="alert">
        <p className="font-semibold">This did not load</p>
        <p className="dim small mt-1 mb-4">{state.error}</p>
        <button type="button" className="button gray small" onClick={state.retry}>
          Try again
        </button>
      </div>
    );
  }
  if (state.data === null) {
    return (
      <div className="skeleton" style={{ height }} role="status">
        <span className="sr-only">Loading</span>
      </div>
    );
  }
  return (
    <div className={state.stale ? "stale" : undefined} aria-busy={state.stale}>
      {children(state.data)}
    </div>
  );
}
