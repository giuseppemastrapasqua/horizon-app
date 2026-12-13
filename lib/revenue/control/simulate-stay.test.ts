import { describe, expect, it } from "vitest";
import { parseStayQuoteAmount, simulateStay, type StayQuoteInput } from "./simulate-stay";

const input: StayQuoteInput = {
  gross: 600, nights: 3, guests: 4, maxGuests: 6,
  otaPercent: 19.5, cleaning: 70, managementPercent: 20,
  managementVatMode: "NONE", managementVatPercent: null,
  comparableBasisConfirmed: true,
  quotes: [{ listing: "A", gross: 620 }, { listing: "B", gross: 645 }, { listing: "C", gross: 700 }],
};

describe("stay quote amount input", () => {
  it.each([
    ["1.250,50 €", 1250.5],
    ["€\u00a01.250,50", 1250.5],
    ["1.250", 1250],
    ["1250.50", 1250.5],
    ["1250,50", 1250.5],
    ["0", 0],
  ])(
    "accepts %s without changing its value", (raw, expected) => {
      expect(parseStayQuoteAmount(raw)).toBe(expected);
    },
  );
  it.each(["", "€", "1,250.50", "1.25,50", "1,250", "€12 €", "-12", "1e3", "12 euro", "12,3456"])(
    "rejects malformed or ambiguous input %s", (raw) => {
      expect(parseStayQuoteAmount(raw)).toBeNull();
    },
  );
});

describe("stay quote simulation", () => {
  it("uses the complete stay gross and deducts cleaning once", () => {
    expect(simulateStay(input)).toMatchObject({
      net: { ota: 11700, cleaning: 7000, management: 8260, owner: 33040, perNight: 11013 },
      market: { median: 64500, difference: -4500 },
    });
  });
  it("does not turn a missing OTA rate into zero", () => {
    expect(simulateStay({ ...input, otaPercent: null })).toMatchObject({ net: null });
    expect(simulateStay({ ...input, otaPercent: 0 })).toMatchObject({ net: { ota: 0 } });
  });
  it("respects the configured management VAT handling", () => {
    expect(simulateStay({ ...input, managementVatMode: "INCLUDED", managementVatPercent: 22 })).toMatchObject({ net: { owner: 33040 } });
    expect(simulateStay({ ...input, managementVatMode: "EXCLUDED", managementVatPercent: 22 })).toMatchObject({ net: { owner: 31223 } });
    expect(simulateStay({ ...input, managementVatMode: "EXCLUDED" })).toMatchObject({ net: null });
  });
  it("suppresses comparisons without matching conditions or distinct listings", () => {
    expect(simulateStay({ ...input, comparableBasisConfirmed: false })).toMatchObject({ market: null });
    expect(simulateStay({ ...input, quotes: [{ listing: "A", gross: 201 }, { listing: " a ", gross: 202 }, { listing: "B", gross: 203 }] })).toMatchObject({ market: null });
  });
  it("preserves losses and rejects invalid occupancy", () => {
    expect(simulateStay({ ...input, gross: 50, otaPercent: 0 })).toMatchObject({ net: { owner: -2000 } });
    expect(simulateStay({ ...input, nights: 0 })).toEqual({ status: "invalid" });
    expect(simulateStay({ ...input, guests: 7 })).toEqual({ status: "invalid" });
  });
});
