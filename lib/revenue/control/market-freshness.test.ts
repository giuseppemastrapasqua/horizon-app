import { describe, expect, it } from "vitest";
import { assessMarketFreshness, marketAgeHours, parseMarketLocalInput, toMarketLocalInput } from "./market-freshness";

const capture = Date.parse("2026-12-14T09:00:00+01:00");
const minute = 60_000;

describe("manual decision window for comparable offers", () => {
  it("becomes historic exactly when the selected window expires", () => {
    expect(assessMarketFreshness(capture, capture + 120 * minute - 1, 2)).toMatchObject({ status: "fresh", ageMinutes: 119 });
    expect(assessMarketFreshness(capture, capture + 120 * minute, 2)).toMatchObject({ status: "historic", ageMinutes: 120 });
  });

  it("uses the selected intraday limit instead of treating all collected offers as current", () => {
    const now = capture + 90 * minute;
    expect(assessMarketFreshness(capture, now, marketAgeHours("1")).status).toBe("historic");
    expect(assessMarketFreshness(capture, now, marketAgeHours("4")).status).toBe("fresh");
    expect(marketAgeHours("")).toBe(2);
  });

  it("never treats missing, invalid or future times as fresh", () => {
    expect(assessMarketFreshness(null, capture, 2).status).toBe("missing");
    expect(assessMarketFreshness(NaN, capture, 2).status).toBe("invalid");
    expect(assessMarketFreshness(capture, capture - minute, 2).status).toBe("future");
  });

  it("reads the calendar in local time and rejects rollover and malformed values", () => {
    const local = new Date(2026, 11, 14, 9, 5);
    expect(toMarketLocalInput(local)).toBe("2026-12-14T09:05");
    expect(parseMarketLocalInput("2026-12-14T09:05")).toBe(local.getTime());
    expect(parseMarketLocalInput("2026-02-31T09:05")).toBeNaN();
    expect(parseMarketLocalInput("09:05")).toBeNaN();
    expect(parseMarketLocalInput("")).toBeNull();
  });
});
