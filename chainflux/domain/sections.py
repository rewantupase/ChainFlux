"""Stable identifiers for product sections.

The web shell uses the same ids in `apps/web/src/sections.ts`.
Engines and alerts use them to say where a figure can be inspected.
"""

from enum import StrEnum


class SectionId(StrEnum):
    COMMAND_CENTER = "command-center"
    DEMAND_INTELLIGENCE = "demand-intelligence"
    INVENTORY_INTELLIGENCE = "inventory-intelligence"
    SUPPLIER_INTELLIGENCE = "supplier-intelligence"
    PROCUREMENT_STUDIO = "procurement-studio"
    RISK_SIMULATION = "risk-simulation"
    AI_DECISION_WORKSPACE = "ai-decision-workspace"
