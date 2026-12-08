import { readFileSync } from "node:fs";
import { formatMoney } from "@duna/core";
import { createChartScene } from "@tanstack/charts";
import { renderChartSvg } from "@tanstack/charts/svg";
import { describe, expect, it } from "vitest";
import {
  barDefinition,
  sparklineDefinition,
  tooltipContent,
  trendDefinition,
} from "./chart-definitions";
import {
  CHART_TONES,
  chartCategories,
  chartMax,
  chartRows,
  formatChartValue,
  hasChartData,
  rankingSummary,
  shortLabel,
  trendSummary,
  type ChartSeries,
} from "./chart-model";

const weeks: ChartSeries = {
  id: "bookings",
  label: "Places booked",
  data: [
    { key: "2026-11-02", label: "Nov 2", value: 40 },
    { key: "2026-11-09", label: "Nov 9", value: 52 },
    { key: "2026-11-16", label: "Nov 16", value: null },
    { key: "2026-11-23", label: "Nov 23", value: 61 },
  ],
};

const delivered: ChartSeries = {
  id: "delivered",
  label: "Delivered",
  data: [
    { key: "2026-11-09", label: "Nov 9", value: 48, detail: "Event week" },
    { key: "2026-11-30", label: "Nov 30", value: 20 },
  ],
};

/** Builds the scene and serialises it, as the server render does. */
function svgOf(definition: Parameters<typeof createChartScene>[0]): string {
  const scene = createChartScene(definition, { width: 480, height: 220 });
  return renderChartSvg(scene, { ariaLabel: "Chart" });
}

describe("formatChartValue", () => {
  it("counts with grouping, and units after the number", () => {
    expect(formatChartValue(1240)).toBe("1,240");
    expect(
      formatChartValue(7.46, { kind: "number", digits: 1, unit: "h" }),
    ).toBe("7.5 h");
    expect(formatChartValue(8200, { kind: "number", unit: "kcal" })).toBe(
      "8,200 kcal",
    );
  });

  it("shortens big counts on an axis only", () => {
    expect(formatChartValue(12_500, { kind: "number" }, "axis")).toBe("12.5K");
    expect(formatChartValue(12_500, { kind: "number" })).toBe("12,500");
    expect(formatChartValue(2.5, { kind: "number" }, "axis")).toBe("2.5");
  });

  it("rounds percentages (values are 0 to 100)", () => {
    expect(formatChartValue(82.4, { kind: "percent" })).toBe("82%");
    expect(formatChartValue(100, { kind: "percent" }, "axis")).toBe("100%");
  });

  it("formats money from minor units through the shared formatMoney", () => {
    const money = { kind: "money", currency: "USD" } as const;
    expect(formatChartValue(124_000, money)).toBe(formatMoney(124_000, "USD"));
    expect(formatChartValue(124_000, money, "axis")).toBe("$1,240");
    expect(formatChartValue(1_248_000, money, "axis")).toBe("$12.5K");
    expect(formatChartValue(5_000, { kind: "money", currency: "EUR" })).toBe(
      formatMoney(5_000, "EUR"),
    );
  });

  it("never shows a missing value as zero", () => {
    expect(formatChartValue(null)).toBe("Not recorded");
    expect(formatChartValue(undefined, { kind: "percent" })).toBe(
      "Not recorded",
    );
    expect(formatChartValue(Number.NaN)).toBe("Not recorded");
  });
});

describe("chart data mapping", () => {
  it("orders categories by first appearance across series", () => {
    expect(chartCategories([weeks, delivered]).map((c) => c.key)).toEqual([
      "2026-11-02",
      "2026-11-09",
      "2026-11-16",
      "2026-11-23",
      "2026-11-30",
    ]);
  });

  it("flattens series into rows with words, tones and axis order", () => {
    const rows = chartRows([weeks, delivered]);
    expect(rows).toHaveLength(6);
    expect(rows[0]).toMatchObject({
      series: "bookings",
      seriesLabel: "Places booked",
      key: "2026-11-02",
      valueText: "40",
      color: "var(--td-chart-ink)",
      order: 0,
    });
    const late = rows.find((row) => row.key === "2026-11-30")!;
    expect(late).toMatchObject({
      color: "var(--td-chart-hardwood)",
      order: 4,
    });
    expect(rows.find((row) => row.value === null)!.valueText).toBe(
      "Not recorded",
    );
    expect(rows.find((row) => row.detail)!.detail).toBe("Event week");
  });

  it("lets a datum's tone override its series (a phase, a status)", () => {
    const rows = chartRows([
      {
        id: "load",
        label: "Planned load",
        tone: "haze",
        data: [
          { key: "w1", label: "Week 1", value: 40 },
          { key: "w2", label: "Week 2", value: 20, tone: "dune" },
        ],
      },
    ]);
    expect(rows.map((row) => row.color)).toEqual([
      "var(--td-chart-haze)",
      "var(--td-chart-dune)",
    ]);
  });

  it("knows when there is nothing to draw", () => {
    expect(hasChartData([weeks])).toBe(true);
    expect(hasChartData([])).toBe(false);
    expect(
      hasChartData([
        { id: "x", label: "X", data: [{ key: "a", label: "A", value: null }] },
      ]),
    ).toBe(false);
  });

  it("finds the top of the scale, stacked or side by side", () => {
    expect(chartMax([weeks, delivered])).toBe(61);
    expect(chartMax([weeks, delivered], true)).toBe(100);
    expect(chartMax([])).toBe(0);
  });

  it("cuts long axis labels and keeps short ones whole", () => {
    expect(shortLabel("Open play")).toBe("Open play");
    expect(shortLabel("Tuesday evening beginners clinic", 16)).toBe(
      "Tuesday evening…",
    );
  });
});

describe("chart words", () => {
  it("says a trend's direction, ends and high point", () => {
    expect(trendSummary("Places booked", weeks.data)).toBe(
      "Places booked: up from 40 (Nov 2) to 61 (Nov 23).",
    );
    expect(
      trendSummary(
        "Sleep",
        [
          { key: "a", label: "Mon", value: 7 },
          { key: "b", label: "Tue", value: 8.5 },
          { key: "c", label: "Wed", value: 6 },
        ],
        { kind: "number", digits: 1, unit: "h" },
      ),
    ).toBe("Sleep: down from 7 h (Mon) to 6 h (Wed); highest 8.5 h (Tue).");
    expect(trendSummary("Steps", [])).toBe("Steps: nothing recorded yet.");
  });

  it("names the highest and lowest of a ranking", () => {
    expect(
      rankingSummary(
        "Places filled",
        [
          { key: "a", label: "Clinic", value: 92 },
          { key: "b", label: "Open play", value: 40 },
        ],
        { kind: "percent" },
      ),
    ).toBe(
      "Places filled, 2 items: highest Clinic (92%), lowest Open play (40%).",
    );
  });
});

describe("chart definitions", () => {
  it("draw every chart form without the library's default blue", () => {
    const definitions = [
      barDefinition({ series: [weeks] }),
      barDefinition({
        series: [weeks],
        orientation: "horizontal",
        max: 100,
        format: { kind: "percent" },
      }),
      barDefinition({ series: [weeks, delivered] }),
      barDefinition({ series: [weeks, delivered], layout: "stacked" }),
      trendDefinition({ series: [weeks] }),
      trendDefinition({ series: [weeks, delivered] }),
      sparklineDefinition({ series: weeks }),
    ];
    for (const definition of definitions) {
      const svg = svgOf(definition);
      expect(svg).toContain("<svg");
      expect(svg).not.toMatch(/#2563eb|#06b6d4|#8b5cf6/i);
    }
  });

  it("writes each bar's value and skips the unrecorded week", () => {
    const svg = svgOf(barDefinition({ series: [weeks] }));
    for (const value of ["40", "52", "61"]) expect(svg).toContain(`>${value}<`);
    expect(svg).not.toContain("Not recorded");
  });

  it("keeps tick labels at the 12px floor and full strength", () => {
    const svg = svgOf(barDefinition({ series: [weeks] }));
    expect(svg).toContain('font-size="12"');
    expect(svg).not.toMatch(/font-size="(?:[0-9]|1[01])"/);
    expect(svg).not.toContain('fill-opacity="0.68"');
  });

  it("fixes the value scale when given a maximum", () => {
    const svg = svgOf(
      barDefinition({
        series: [weeks],
        orientation: "horizontal",
        max: 100,
        format: { kind: "percent" },
      }),
    );
    expect(svg).toContain(">100%<");
  });

  it("puts the category, the series and the value in the tooltip", () => {
    const rows = chartRows([weeks, delivered]);
    const nov9 = rows.filter((row) => row.key === "2026-11-09");
    expect(tooltipContent([{ datum: nov9[0]! }], true)).toEqual({
      title: "Nov 9",
      rows: [{ label: "Places booked", value: "52" }],
    });
    expect(
      tooltipContent(
        nov9.map((datum) => ({ datum })),
        false,
      ),
    ).toEqual({
      title: "Nov 9",
      rows: [
        {
          label: "Places booked",
          value: "52",
          color: "var(--td-chart-ink)",
        },
        {
          label: "Delivered",
          value: "48 · Event week",
          color: "var(--td-chart-hardwood)",
        },
      ],
    });
  });
});

describe("chart palette", () => {
  const css = readFileSync(`${import.meta.dirname}/chart.css`, "utf8");

  it("defines every tone from a Tideline role, and TanStack's six", () => {
    for (const tone of CHART_TONES) {
      expect(css).toMatch(new RegExp(`--td-chart-${tone}: var\\(--td-`));
    }
    for (let index = 1; index <= 6; index += 1) {
      expect(css).toMatch(new RegExp(`--ts-chart-${index}: var\\(--td-chart-`));
    }
  });

  it("never paints with the live colour", () => {
    expect(css).not.toMatch(/--td-(live|solar|brand-solar)/);
  });
});
