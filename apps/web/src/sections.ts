import type { LucideIcon } from "lucide-react";
import {
  Boxes,
  House,
  ShieldAlert,
  ShoppingCart,
  Sparkles,
  TrendingUp,
  Truck,
} from "lucide-react";

export const sectionIds = [
  "command-center",
  "demand-intelligence",
  "inventory-intelligence",
  "supplier-intelligence",
  "procurement-studio",
  "risk-simulation",
  "ai-decision-workspace",
] as const;

export type SectionId = (typeof sectionIds)[number];

export interface Section {
  id: SectionId;
  title: string;
  /** Short name for the tab bar. */
  tab: string;
  icon: LucideIcon;
}

export const sections: readonly Section[] = [
  { id: "command-center", title: "Command Center", tab: "Home", icon: House },
  { id: "demand-intelligence", title: "Demand", tab: "Demand", icon: TrendingUp },
  { id: "inventory-intelligence", title: "Inventory", tab: "Stock", icon: Boxes },
  { id: "supplier-intelligence", title: "Suppliers", tab: "Suppliers", icon: Truck },
  { id: "procurement-studio", title: "Procurement", tab: "Buy", icon: ShoppingCart },
  { id: "risk-simulation", title: "Risk Lab", tab: "Risk", icon: ShieldAlert },
  { id: "ai-decision-workspace", title: "Ask ChainFlux", tab: "Ask", icon: Sparkles },
];

export function isSectionId(value: string): value is SectionId {
  return sectionIds.some((id) => id === value);
}

export function sectionFromHash(hash: string): SectionId {
  const value = hash.replace(/^#/, "");
  return isSectionId(value) ? value : "command-center";
}

export function getSection(id: SectionId): Section {
  const section = sections.find((item) => item.id === id);
  if (!section) {
    throw new Error(`Unknown section: ${id}`);
  }
  return section;
}
