import type { Decision, PlanLine } from "./types";

/** True in the static demo, which replays recorded API responses. */
export const isDemo = import.meta.env.MODE === "demo";

export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

export function apiBaseUrl(): string {
  const configured = import.meta.env.VITE_API_BASE_URL?.trim();
  if (configured) {
    return configured.replace(/\/$/, "");
  }
  return import.meta.env.DEV ? "http://127.0.0.1:8000" : "";
}

function readErrorMessage(payload: unknown, status: number): string {
  const message = (payload as { error?: { message?: unknown } } | null)?.error?.message;
  return typeof message === "string" ? message : `The server returned HTTP ${status}.`;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${apiBaseUrl()}${path}`, {
      ...init,
      headers: { Accept: "application/json", "Content-Type": "application/json" },
    });
  } catch {
    throw new ApiError("The ChainFlux server did not respond. Check that it is running.", 0);
  }
  if (response.status === 204) {
    return undefined as T;
  }
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ApiError(readErrorMessage(payload, response.status), response.status);
  }
  return payload as T;
}

let recordings: Promise<Map<string, unknown>> | null = null;

function loadRecordings(): Promise<Map<string, unknown>> {
  recordings ??= fetch("./recordings.json")
    .then((response) => {
      if (!response.ok) {
        throw new Error(String(response.status));
      }
      return response.json() as Promise<{ path: string; body: unknown }[]>;
    })
    .then((rows) => new Map(rows.map((row) => [row.path, row.body])))
    .catch(() => {
      recordings = null;
      throw new ApiError("The demo data did not load. Check your connection.", 0);
    });
  return recordings;
}

const cache = new Map<string, Promise<unknown>>();

/** Engine results are deterministic, so each path is fetched once per visit. */
export function get<T>(path: string): Promise<T> {
  let pending = cache.get(path);
  if (!pending) {
    pending = isDemo
      ? loadRecordings().then((rows) => {
          if (!rows.has(path)) {
            throw new ApiError("This combination is not in the demo.", 404);
          }
          return rows.get(path);
        })
      : request<unknown>(path);
    cache.set(path, pending);
    pending.catch(() => cache.delete(path));
  }
  return pending as Promise<T>;
}

export function getFresh<T>(path: string): Promise<T> {
  return request<T>(path);
}

// Decisions are saved on the server, or in this browser when running the demo.

const DEMO_KEY = "chainflux.decisions";

function readDemo(): Decision[] {
  try {
    const rows: unknown = JSON.parse(localStorage.getItem(DEMO_KEY) ?? "[]");
    return Array.isArray(rows) ? (rows as Decision[]) : [];
  } catch {
    return [];
  }
}

function writeDemo(rows: Decision[]): void {
  try {
    localStorage.setItem(DEMO_KEY, JSON.stringify(rows));
  } catch {
    // Storage can be blocked. The decision still holds for this visit.
  }
}

let demoRows: Decision[] | null = null;

export async function listDecisions(): Promise<Decision[]> {
  if (!isDemo) {
    return request<Decision[]>("/api/decisions");
  }
  demoRows ??= readDemo();
  return demoRows;
}

export async function saveDecision(
  line: PlanLine,
  status: Decision["status"],
): Promise<Decision> {
  if (!isDemo) {
    return request<Decision>(`/api/decisions/${line.id}`, {
      method: "PUT",
      body: JSON.stringify({ status, quantity: line.quantity }),
    });
  }
  const decision: Decision = {
    id: line.id,
    product_id: line.product_id,
    supplier_id: line.supplier_id,
    quantity: line.quantity,
    cost: line.cost,
    status,
    decided_at: new Date().toISOString(),
  };
  demoRows = [decision, ...(demoRows ?? readDemo()).filter((row) => row.id !== line.id)];
  writeDemo(demoRows);
  return decision;
}

export async function removeDecision(id: string): Promise<void> {
  if (!isDemo) {
    return request<void>(`/api/decisions/${id}`, { method: "DELETE" });
  }
  demoRows = (demoRows ?? readDemo()).filter((row) => row.id !== id);
  writeDemo(demoRows);
}
