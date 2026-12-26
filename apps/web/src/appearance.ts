export type Appearance = "auto" | "light" | "dark";

export const appearances: readonly { value: Appearance; label: string }[] = [
  { value: "auto", label: "Automatic" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

const KEY = "chainflux.appearance";

export function readAppearance(): Appearance {
  try {
    const value = localStorage.getItem(KEY);
    return value === "light" || value === "dark" ? value : "auto";
  } catch {
    return "auto";
  }
}

export function applyAppearance(value: Appearance): void {
  if (value === "auto") {
    delete document.documentElement.dataset.appearance;
  } else {
    document.documentElement.dataset.appearance = value;
  }
  try {
    localStorage.setItem(KEY, value);
  } catch {
    // Storage can be blocked. The choice still holds for this visit.
  }
}
