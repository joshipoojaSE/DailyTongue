import { describe, expect, it } from "vitest";
import { byMonth, formatDuration } from "./progress.js";

// Every day from `first` to `last`, with the minutes given by date and 0 on the rest.
function daysBetween(first, last, minutes = {}) {
  const days = [];
  for (let t = Date.parse(first); t <= Date.parse(last); t += 86_400_000) {
    const date = new Date(t).toISOString().slice(0, 10);
    days.push({ date, minutes: minutes[date] ?? 0 });
  }
  return days;
}

describe("formatDuration", () => {
  it("uses hours from 60 minutes", () => {
    expect([0, 59, 60, 69, 7720].map(formatDuration)).toEqual([
      "0 min",
      "59 min",
      "1h",
      "1h 9m",
      "128h 40m",
    ]);
  });
});

describe("byMonth", () => {
  it("splits at month and year boundaries", () => {
    const days = daysBetween("2025-12-30", "2026-01-02", {
      "2025-12-31": 20,
      "2026-01-01": 45,
      "2026-01-02": 5,
    });
    const months = byMonth(days, 60);
    expect(months.map((m) => [m.month, m.minutes, m.days.length])).toEqual([
      ["2025-12", 20, 2],
      ["2026-01", 50, 2],
    ]);
  });

  it("counts days that reached the goal", () => {
    const days = daysBetween("2026-03-01", "2026-03-04", {
      "2026-03-01": 59,
      "2026-03-02": 60,
      "2026-03-03": 90,
    });
    expect(byMonth(days, 60)[0].goalDays).toBe(2);
  });

  it("keeps months without practice", () => {
    const days = daysBetween("2026-01-31", "2026-03-01", { "2026-01-31": 10, "2026-03-01": 10 });
    expect(byMonth(days, 60).map((m) => m.minutes)).toEqual([10, 0, 10]);
  });
});
