import { createContext, useContext } from "react";

import type { Catalog, Decision, PlanLine, Product, Supplier, Warehouse } from "./api/types";
import type { SectionId } from "./sections";

export interface Workspace {
  catalog: Catalog;
  product: (id: string) => Product;
  supplier: (id: string) => Supplier;
  warehouse: (id: string) => Warehouse;
  decisions: Decision[];
  decide: (lines: PlanLine[], status: Decision["status"]) => Promise<void>;
  undecide: (id: string) => Promise<void>;
  /** Open a section, optionally focused on one product, supplier or scenario. */
  go: (section: SectionId, focus?: string) => void;
  notify: (message: string) => void;
}

const WorkspaceContext = createContext<Workspace | null>(null);
export const WorkspaceProvider = WorkspaceContext.Provider;

export function useWorkspace(): Workspace {
  const value = useContext(WorkspaceContext);
  if (!value) {
    throw new Error("useWorkspace needs a WorkspaceProvider");
  }
  return value;
}

export function lookup<T extends { id: string }>(items: T[]): (id: string) => T {
  const map = new Map(items.map((item) => [item.id, item]));
  return (id) => {
    const found = map.get(id);
    if (!found) {
      throw new Error(`Unknown id: ${id}`);
    }
    return found;
  };
}
