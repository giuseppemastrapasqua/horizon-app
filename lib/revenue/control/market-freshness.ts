export const MARKET_AGE_HOURS = [1, 2, 4, 8] as const;
export const DEFAULT_MARKET_AGE_HOURS = 2;
type MarketAgeHours = (typeof MARKET_AGE_HOURS)[number];

const MINUTE_MS = 60_000;

export function marketAgeHours(raw: string): MarketAgeHours {
  return MARKET_AGE_HOURS.find((hours) => String(hours) === raw) ?? DEFAULT_MARKET_AGE_HOURS;
}

export function toMarketLocalInput(value: Date) {
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}T${pad(value.getHours())}:${pad(value.getMinutes())}`;
}

export function parseMarketLocalInput(raw: string): number | null {
  if (!raw) return null;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(raw)) return NaN;
  const value = new Date(raw);
  return Number.isFinite(value.getTime()) && toMarketLocalInput(value) === raw ? value.getTime() : NaN;
}

export function assessMarketFreshness(observedAt: number | null, now: number, maxAgeHours: MarketAgeHours) {
  if (observedAt === null) return { status: "missing" } as const;
  if (!Number.isFinite(observedAt) || !Number.isFinite(now)) return { status: "invalid" } as const;
  const ageMs = now - observedAt;
  if (ageMs < 0) return { status: "future" } as const;
  const ageMinutes = Math.floor(ageMs / MINUTE_MS);
  const status = ageMs < maxAgeHours * 60 * MINUTE_MS ? "fresh" : "historic";
  return { status, ageMinutes, observedAt, maxAgeHours } as const;
}
