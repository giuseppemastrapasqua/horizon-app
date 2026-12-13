export type StayQuote = {listing: string; gross: number};
export type StayQuoteInput = {
  gross: number; nights: number; guests: number; maxGuests: number;
  otaPercent: number | null; cleaning: number | null; managementPercent: number | null;
  managementVatMode: "NONE" | "INCLUDED" | "EXCLUDED" | null;
  managementVatPercent: number | null;
  comparableBasisConfirmed?: boolean; quotes?: StayQuote[];
};

export function parseStayQuoteAmount(raw: string): number | null {
  const trimmed = raw.trim();
  const value = trimmed.startsWith("€") ? trimmed.slice(1).trim()
    : trimmed.endsWith("€") ? trimmed.slice(0, -1).trim() : trimmed;

  if (/^\d{1,6}(?:[.,]\d{1,2})?$/.test(value)) {
    return Number(value.replace(",", "."));
  }
  if (/^\d{1,3}\.\d{3}(?:,\d{1,2})?$/.test(value)) {
    return Number(value.replace(".", "").replace(",", "."));
  }
  return null;
}

export function simulateStay(input: StayQuoteInput) {
  const validAmount = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100000;
  const validRate = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100;
  const cents = (value: number) => Math.round((value + Number.EPSILON) * 100);
  if (!Number.isInteger(input.nights) || input.nights < 1 || input.nights > 90 ||
      !Number.isInteger(input.guests) || input.guests < 1 ||
      !Number.isInteger(input.maxGuests) || input.guests > input.maxGuests ||
      !validAmount(input.gross) || input.gross <= 0) return { status: "invalid" } as const;
  const gross = cents(input.gross);
  const feesKnown = validAmount(input.cleaning) && validRate(input.otaPercent) &&
    validRate(input.managementPercent) && input.managementVatMode !== null && ["INCLUDED", "EXCLUDED", "NONE"].includes(input.managementVatMode) &&
    (input.managementVatMode === "NONE" || validRate(input.managementVatPercent));
  let net: null | { ota: number; cleaning: number; management: number; owner: number; perNight: number } = null;
  if (feesKnown && input.otaPercent !== null && input.cleaning !== null && input.managementPercent !== null) {
    const ota = Math.round(gross * input.otaPercent / 100);
    const cleaning = cents(input.cleaning);
    const nominal = Math.round(Math.max(0, gross - ota - cleaning) * input.managementPercent / 100);
    const management = input.managementVatMode === "EXCLUDED"
      ? nominal + Math.round(nominal * (input.managementVatPercent ?? 0) / 100)
      : nominal;
    const owner = gross - ota - cleaning - management;
    net = { ota, cleaning, management, owner, perNight: Math.round(owner / input.nights) };
  }
  const quotes = input.quotes ?? [];
  const comparable = input.comparableBasisConfirmed === true && quotes.length >= 3 && quotes.length <= 7 &&
    quotes.every(q => q && validAmount(q.gross) && q.gross > 0 && typeof q.listing === "string" && q.listing.trim() !== "") &&
    new Set(quotes.map(q => q.listing.trim().toLowerCase())).size === quotes.length;
  let market: null | { count: number; median: number; difference: number } = null;
  if (comparable) {
    const sorted = quotes.map(q => cents(q.gross)).sort((a,b) => a-b);
    const midpoint = Math.floor(sorted.length / 2);
    const median = sorted.length % 2 ? sorted[midpoint] : Math.round((sorted[midpoint-1] + sorted[midpoint]) / 2);
    market = { count: sorted.length, median, difference: gross - median };
  }
  return { status: "ok", net, market } as const;
}
