import { describe, expect, it, vi } from "vitest";
import { fetchVrboPilotObservation, validVrboPilotDates, type VrboPilotRequest } from "./serpapi-vrbo-pilot";

const request: VrboPilotRequest = { propertyId: "123456", adults: 8, checkIn: "2027-01-15", checkOut: "2027-01-17" };
const testKey = "fixture-provider-key";
const now = () => Date.parse("2026-12-14T11:47:03Z");
const payload = {
  search_parameters: { engine: "vrbo_property", locale: "it-it", property_id: "123456", adults: 8,
    check_in_date: "2027-01-15", check_out_date: "2027-01-17" },
  search_metadata: { id: "sample-request-12345", status: "Success", created_at: "2026-12-14 11:47:01 UTC" },
  property_result: { title: "Appartamento di prova", extracted_total_price: 1273, total_price: "1273 €",
    price_disclaimer: "tasse e oneri inclusi" },
};
const fake = (response: unknown) => vi.fn<typeof fetch>().mockResolvedValue(Response.json(response));

describe("Vrbo pilot in read-only mode", () => {
  it("uses a fresh fixed-property quote and only keeps evidence needed for comparison", async () => {
    const fetcher = fake(payload);
    const result = await fetchVrboPilotObservation(request, testKey, fetcher, now);
    expect(result).toMatchObject({ status: "price-observed", totalCents: 127300, capturedAt: "2026-12-14T11:47:01.000Z",
      taxAndFeeBasis: "included", cancellation: "not-verified" });
    const [url, options] = fetcher.mock.calls[0];
    expect(String(url)).toContain("https://serpapi.com/search.json?");
    expect(Object.fromEntries(new URL(String(url)).searchParams)).toMatchObject({ property_id: "123456", adults: "8", locale: "it-it", no_cache: "true" });
    expect(options).toMatchObject({ method: "GET", redirect: "error" });
    expect(JSON.stringify(result)).not.toContain(testKey);
  });

  it("rejects a reply for another property, occupancy, or date", async () => {
    for (const change of [{ property_id: "999999" }, { adults: 4 }, { check_out_date: "2027-01-18" }]) {
      const response = { ...payload, search_parameters: { ...payload.search_parameters, ...change } };
      expect(await fetchVrboPilotObservation(request, testKey, fake(response), now)).toMatchObject({ status: "not-verified", reason: "different-request" });
    }
  });

  it("distinguishes stale readings, missing price, currency and tax information", async () => {
    const stale = { ...payload, search_metadata: { ...payload.search_metadata, created_at: "2026-12-14 09:47:01 UTC" } };
    expect(await fetchVrboPilotObservation(request, testKey, fake(stale), now)).toMatchObject({ reason: "timestamp" });
    for (const property of [{ extracted_total_price: null }, { total_price: "$1273" }]) {
      expect(await fetchVrboPilotObservation(request, testKey, fake({ ...payload, property_result: { ...payload.property_result, ...property } }), now))
        .toMatchObject({ status: "not-verified", reason: "missing-total" });
    }
    const feesOnly = { ...payload, property_result: { ...payload.property_result, price_disclaimer: "all fees included" } };
    expect(await fetchVrboPilotObservation(request, testKey, fake(feesOnly), now)).toMatchObject({ status: "price-observed", taxAndFeeBasis: "unknown" });
  });

  it("classifies denied access, quotas and transport errors without leaking the request URL", async () => {
    for (const [status, reason] of [[401, "access"], [429, "limit"]] as const) {
      const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(testKey, {status}));
      const result = await fetchVrboPilotObservation(request, testKey, fetcher, now);
      expect(result).toMatchObject({ status: "not-verified", reason });
      expect(JSON.stringify(result)).not.toContain(testKey);
    }
    const transport = vi.fn<typeof fetch>().mockRejectedValue(new Error(`https://serpapi.com/search.json?api_key=${testKey}`));
    const result = await fetchVrboPilotObservation(request, testKey, transport, now);
    expect(result).toMatchObject({ status: "not-verified", reason: "provider" });
    expect(JSON.stringify(result)).not.toContain(testKey);
  });

  it("does not make a request with an invalid date, property ID or empty key", async () => {
    expect(validVrboPilotDates("2027-02-31", "2027-03-05")).toBe(false);
    expect(validVrboPilotDates("2027-01-15", "2027-01-15")).toBe(false);
    const fetcher = fake(payload);
    await expect(fetchVrboPilotObservation(request, "", fetcher)).rejects.toThrow("non valida");
    await expect(fetchVrboPilotObservation({ ...request, propertyId: "url" }, testKey, fetcher)).rejects.toThrow("non valida");
    expect(fetcher).not.toHaveBeenCalled();
  });
});
