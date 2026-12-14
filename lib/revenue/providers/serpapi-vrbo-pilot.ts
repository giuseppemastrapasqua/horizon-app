export type VrboPilotRequest = {
  propertyId: string;
  adults: 4 | 8;
  checkIn: string;
  checkOut: string;
};

type NoQuoteReason = "access" | "limit" | "provider" | "different-request" | "timestamp" | "missing-total";

export type VrboPilotObservation = VrboPilotRequest & (
  | { status: "price-observed"; capturedAt: string; searchId: string; title: string; totalCents: number; taxAndFeeBasis: "included" | "unknown"; cancellation: "not-verified" }
  | { status: "not-verified"; reason: NoQuoteReason }
);

const ENDPOINT = "https://serpapi.com/search.json";
const object = (value: unknown) => typeof value === "object" && value !== null && !Array.isArray(value)
  ? value as Record<string, unknown> : {};

function parsedDay(text: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const date = new Date(`${text}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === text ? date.getTime() : null;
}

export function validVrboPilotDates(checkIn: string, checkOut: string) {
  const start = parsedDay(checkIn);
  const end = parsedDay(checkOut);
  return start !== null && end !== null && end > start;
}

function parseProviderTime(value: unknown) {
  if (typeof value !== "string") return NaN;
  const normalized = value.replace(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}) UTC$/, "$1T$2Z");
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(normalized)) return NaN;
  return Date.parse(normalized);
}

function normalizeReply(request: VrboPilotRequest, raw: unknown, startedAt: number, endedAt: number): VrboPilotObservation {
  const fail = (reason: NoQuoteReason): VrboPilotObservation => ({ ...request, status: "not-verified", reason });
  const reply = object(raw);
  const parameters = object(reply.search_parameters);
  const metadata = object(reply.search_metadata);
  const property = object(reply.property_result);
  if (metadata.status !== "Success" || reply.error) return fail("provider");
  if (parameters.engine !== "vrbo_property" || String(parameters.property_id) !== request.propertyId ||
    String(parameters.adults) !== String(request.adults) || parameters.check_in_date !== request.checkIn ||
    parameters.check_out_date !== request.checkOut || parameters.locale !== "it-it" ||
    (property.check_in_date != null && property.check_in_date !== request.checkIn) ||
    (property.check_out_date != null && property.check_out_date !== request.checkOut)) return fail("different-request");

  const providerMs = parseProviderTime(metadata.created_at);
  if (!Number.isFinite(providerMs) || providerMs < startedAt - 300_000 || providerMs > endedAt + 60_000 ||
    typeof metadata.id !== "string" || !/^[a-z0-9_-]{8,100}$/i.test(metadata.id)) return fail("timestamp");

  const total = property.extracted_total_price;
  const price = property.total_price;
  const title = property.title;
  if (typeof total !== "number" || !Number.isSafeInteger(Math.round(total * 100)) || total < 0.01 ||
    typeof price !== "string" || !/(?:€|\bEUR\b)/i.test(price) || typeof title !== "string" || !title.trim()) return fail("missing-total");
  const taxAndFeeBasis = typeof property.price_disclaimer === "string" &&
    /^(?:tasse e oneri inclusi|includes taxes (?:&|and) fees)[.!]?$/i.test(property.price_disclaimer.trim())
    ? "included" : "unknown";
  return { ...request, status: "price-observed", capturedAt: new Date(providerMs).toISOString(), searchId: metadata.id,
    title: title.trim().slice(0, 140), totalCents: Math.round(total * 100), taxAndFeeBasis, cancellation: "not-verified" };
}

export async function fetchVrboPilotObservation(
  request: VrboPilotRequest, apiKey: string, fetcher: typeof fetch = fetch, now: () => number = Date.now,
): Promise<VrboPilotObservation> {
  if (!apiKey.trim() || !/^\d{4,20}$/.test(request.propertyId) || ![4, 8].includes(request.adults) ||
    !validVrboPilotDates(request.checkIn, request.checkOut)) throw new Error("Configurazione pilota Vrbo non valida.");
  const url = new URL(ENDPOINT);
  url.search = new URLSearchParams({ api_key: apiKey, engine: "vrbo_property", property_id: request.propertyId,
    locale: "it-it", check_in_date: request.checkIn, check_out_date: request.checkOut,
    adults: String(request.adults), no_cache: "true" }).toString();
  const fail = (reason: NoQuoteReason): VrboPilotObservation => ({ ...request, status: "not-verified", reason });
  const startedAt = now();
  try {
    const response = await fetcher(url, { method: "GET", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(15_000) });
    if (response.status === 401 || response.status === 403) return fail("access");
    if (response.status === 429) return fail("limit");
    if (!response.ok) return fail("provider");
    const raw: unknown = await response.json();
    return normalizeReply(request, raw, startedAt, now());
  } catch {
    // Transport errors may contain the authenticated URL. Do not retain or print them.
    return fail("provider");
  }
}
