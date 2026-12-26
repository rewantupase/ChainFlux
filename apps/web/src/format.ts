const whole = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });

export function units(value: number): string {
  return whole.format(value);
}

/** Rupees in lakh and crore, the way an Indian finance team writes them. */
export function rupees(value: number): string {
  const sign = value < 0 ? "-" : "";
  const size = Math.abs(value);
  if (size >= 1e7) {
    return `${sign}₹${(size / 1e7).toFixed(2)} Cr`;
  }
  if (size >= 1e5) {
    return `${sign}₹${(size / 1e5).toFixed(1)} L`;
  }
  return `${sign}₹${whole.format(size)}`;
}

export function percent(value: number, digits = 0): string {
  return `${(value * 100).toFixed(digits)}%`;
}

export function change(value: number): string {
  const points = Math.round(value * 100);
  return points === 0 ? "No change" : `${points > 0 ? "+" : "-"}${Math.abs(points)}%`;
}

export function days(value: number): string {
  const rounded = Math.round(value);
  return `${whole.format(rounded)} ${rounded === 1 ? "day" : "days"}`;
}

/** Parse a date-only string as a local date, so it never shifts by a day. */
export function localDate(text: string): Date {
  const [year = 1970, month = 1, day = 1] = text.split("-").map(Number);
  return new Date(year, month - 1, day);
}

export function weekLabels(start: string, count: number): string[] {
  const first = localDate(start);
  return Array.from({ length: count }, (_, index) => {
    const day = new Date(first);
    day.setDate(first.getDate() + index * 7);
    return day.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  });
}

export function shortDate(text: string): string {
  return localDate(text).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

export function longDate(text: string): string {
  return localDate(text).toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
}

export function toCsv(rows: (string | number)[][]): string {
  return rows
    .map((row) =>
      row
        .map((cell) => {
          const text = String(cell);
          return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
        })
        .join(","),
    )
    .join("\n");
}
