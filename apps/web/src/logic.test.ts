import { describe, expect, it } from "vitest";

import type { Brief, Run } from "./api/types";
import { rankBriefs } from "./ask";
import { change, localDate, rupees, toCsv, weekLabels } from "./format";
import { isSectionId, sectionFromHash, sectionIds, sections } from "./sections";
import { axisTicks, curvePath } from "./components/charts";
import { verdict } from "./views/Risk";

const brief = (id: string, question: string, keywords: string[]): Brief => ({
  id,
  question,
  keywords,
  answer: "",
  points: [],
  evidence: [],
  featured: false,
});

const briefs = [
  brief("budget", "How much do I need to spend on purchasing?", ["budget", "spend", "order"]),
  brief("supplier-risk", "Which supplier is the biggest risk?", ["supplier", "risk", "late"]),
  brief("product-lite", "What should I do about Nova Lite Phone?", ["nova", "lite", "phone"]),
  brief("product-x5", "What should I do about Nova X5 5G Phone?", ["nova", "x5", "5g", "phone"]),
];

describe("question matching", () => {
  it("picks the brief that shares the rarest words", () => {
    expect(rankBriefs("should we order more nova lite?", briefs)[0]?.id).toBe("product-lite");
    expect(rankBriefs("X5 stock", briefs)[0]?.id).toBe("product-x5");
    expect(rankBriefs("Which supplier is always late?", briefs)[0]?.id).toBe("supplier-risk");
  });

  it("returns nothing when no words match", () => {
    expect(rankBriefs("what is the weather", briefs)).toEqual([]);
    expect(rankBriefs("  ?? ", briefs)).toEqual([]);
  });

  it("finds each brief from its own question", () => {
    for (const item of briefs) {
      expect(rankBriefs(item.question, briefs)[0]?.id).toBe(item.id);
    }
  });
});

describe("formatting", () => {
  it("writes lakh and crore", () => {
    expect(rupees(24_318_465)).toBe("₹2.43 Cr");
    expect(rupees(450_000)).toBe("₹4.5 L");
    expect(rupees(-99_999)).toBe("-₹99,999");
  });

  it("never writes +0%", () => {
    expect(change(0.001)).toBe("No change");
    expect(change(-0.124)).toBe("-12%");
  });

  it("keeps date-only strings on their own day", () => {
    expect(localDate("2026-12-21").getDate()).toBe(21);
    expect(weekLabels("2026-12-21", 2)).toEqual(["21 Dec 2026", "28 Dec 2026"]);
  });

  it("escapes CSV cells", () => {
    expect(toCsv([["a,b", 'say "hi"', 3]])).toBe('"a,b","say ""hi""",3');
  });
});

describe("chart axis", () => {
  it("uses round steps that reach the highest value", () => {
    expect(axisTicks(0, 45)).toEqual([0, 10, 20, 30, 40, 50]);
    expect(axisTicks(0, 1100)).toEqual([0, 500, 1000, 1500]);
    expect(axisTicks(0, 1)).toHaveLength(6);
    expect(axisTicks(0.8, 1).at(-1)).toBeCloseTo(1);
  });
});

describe("smooth lines", () => {
  it("passes through every point without overshooting a peak", () => {
    const path = curvePath([
      [0, 10],
      [10, 0],
      [20, 10],
    ]);
    expect(path).toBe("M0.0 10.0C3.3 6.7 6.7 0.0 10.0 0.0C13.3 0.0 16.7 6.7 20.0 10.0");
    expect(curvePath([])).toBe("");
  });
});

describe("sections", () => {
  it("lists every id once and falls back to the command center", () => {
    expect(sections.map((item) => item.id)).toEqual([...sectionIds]);
    expect(sectionFromHash("#nope")).toBe("command-center");
    expect(isSectionId("risk-simulation")).toBe(true);
  });
});

describe("simulation verdict", () => {
  const run = (median: number) => ({ added_loss_median: median }) as Run;

  it("covers absorbing, helping, barely helping and backfiring", () => {
    expect(verdict(run(0), run(0))).toContain("No response is needed");
    expect(verdict(run(1e7), run(2e6))).toContain("protects ₹80.0 L");
    expect(verdict(run(1e7), run(9.8e6))).toContain("barely helps");
    expect(verdict(run(0), run(1.8e6))).toContain("Do not respond");
  });
});
