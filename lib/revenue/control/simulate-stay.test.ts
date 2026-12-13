import { describe, expect, it } from "vitest";
import {
  estimateGrossForOwnerTarget, estimateListPriceForFinal, parseStayDiscountPercent,
  parseStayQuoteAmount, simulateStay, type StayQuoteInput,
} from "./simulate-stay";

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

describe("stay price for an owner target", () => {
  it("finds the lowest gross in cents when management is not increased by VAT", () => {
    const config = { ...input, nights: 4, guests: 8, maxGuests: 8 };
    const result = estimateGrossForOwnerTarget({ ...config, targetOwner: 800 });
    expect(result).toEqual({ status: "ok", target: 80000, gross: 132919, averagePerNight: 33230, owner: 80000, prudent: false });
    expect(simulateStay({ ...config, gross: 1329.18 })).toMatchObject({ net: { owner: 79999 } });
  });
  it("does not add VAT again when the configured rate includes it", () => {
    const result = estimateGrossForOwnerTarget({ ...input, managementVatMode: "INCLUDED", managementVatPercent: 22, targetOwner: 330.4 });
    expect(result).toMatchObject({ status: "ok", gross: 60000, owner: 33040, prudent: false });
  });
  it("allows for separate VAT rounding and verifies the suggested price against the forward estimate", () => {
    const config = { ...input, managementVatMode: "EXCLUDED" as const, managementVatPercent: 22 };
    const result = estimateGrossForOwnerTarget({ ...config, targetOwner: 330.4 });
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.prudent).toBe(true);
    expect(result.gross).toBeGreaterThan(60000);
    expect(result.owner).toBeGreaterThanOrEqual(33040);
    expect(simulateStay({ ...config, gross: result.gross / 100 })).toMatchObject({ net: { owner: result.owner } });
  });
  it("accepts intentionally zero fees and applies the cleaning cost only once", () => {
    const result = estimateGrossForOwnerTarget({ ...input, otaPercent: 0, managementPercent: 0, targetOwner: 100 });
    expect(result).toMatchObject({ status: "ok", gross: 17000, owner: 10000 });
  });
  it("reports missing OTA, cleaning or additional VAT without assuming zero", () => {
    expect(estimateGrossForOwnerTarget({ ...input, otaPercent: null, targetOwner: 100 })).toEqual({ status: "missing-fees" });
    expect(estimateGrossForOwnerTarget({ ...input, cleaning: null, targetOwner: 100 })).toEqual({ status: "missing-fees" });
    expect(estimateGrossForOwnerTarget({ ...input, managementVatMode: "EXCLUDED", targetOwner: 100 })).toEqual({ status: "missing-fees" });
  });
  it("reports invalid targets and stays outside capacity", () => {
    expect(estimateGrossForOwnerTarget({ ...input, targetOwner: 0 })).toEqual({ status: "invalid" });
    expect(estimateGrossForOwnerTarget({ ...input, targetOwner: NaN })).toEqual({ status: "invalid" });
    expect(estimateGrossForOwnerTarget({ ...input, guests: 7, targetOwner: 100 })).toEqual({ status: "invalid" });
  });
  it("does not propose a gross for a target beyond the simulator range or costs exceeding revenue", () => {
    expect(estimateGrossForOwnerTarget({ ...input, targetOwner: 100000 })).toEqual({ status: "unreachable" });
    expect(estimateGrossForOwnerTarget({ ...input, otaPercent: 100, targetOwner: 100 })).toEqual({ status: "unreachable" });
    expect(estimateGrossForOwnerTarget({ ...input, managementPercent: 90, managementVatMode: "EXCLUDED", managementVatPercent: 22, targetOwner: 100 })).toEqual({ status: "unreachable" });
  });
});

describe("stay list price with an effective discount", () => {
  it("parses an effective rate but does not add up separate promotions", () => {
    expect(parseStayDiscountPercent("27,5 %")).toBe(27.5);
    expect(parseStayDiscountPercent("0")).toBe(0);
    expect(parseStayDiscountPercent("99.99")).toBe(99.99);
    for (const invalid of ["", "100", "20+10", "20%%", "€20", "-5", "19,999"]) {
      expect(parseStayDiscountPercent(invalid)).toBeNull();
    }
  });
  it("recovers the net-target guest price with the effective discount on the full price", () => {
    expect(estimateListPriceForFinal({ finalPrice: 1329.19, effectiveDiscountPercent: 20, nonDiscountable: 0 }))
      .toEqual({ status: "ok", listPrice: 166149, finalPrice: 132919, deduction: 33230 });
  });
  it("does not discount the explicitly exempt part of the price", () => {
    expect(estimateListPriceForFinal({ finalPrice: 1329.19, effectiveDiscountPercent: 20, nonDiscountable: 70 }))
      .toEqual({ status: "ok", listPrice: 164399, finalPrice: 132919, deduction: 31480 });
  });
  it("leaves price unchanged at zero discount or when the whole amount is exempt", () => {
    expect(estimateListPriceForFinal({ finalPrice: 200, effectiveDiscountPercent: 0, nonDiscountable: 50 }))
      .toMatchObject({ status: "ok", listPrice: 20000, deduction: 0 });
    expect(estimateListPriceForFinal({ finalPrice: 200, effectiveDiscountPercent: 20, nonDiscountable: 200 }))
      .toMatchObject({ status: "ok", listPrice: 20000, deduction: 0 });
  });
  it("chooses the lowest cent that still reaches the final price after rounding the deduction", () => {
    expect(estimateListPriceForFinal({ finalPrice: 0.02, effectiveDiscountPercent: 50, nonDiscountable: 0 }))
      .toMatchObject({ status: "ok", listPrice: 4, deduction: 2 });
  });
  it("rejects unknown rates, inconsistent exempt amounts and targets beyond the limit", () => {
    expect(estimateListPriceForFinal({ finalPrice: 200, effectiveDiscountPercent: NaN, nonDiscountable: 0 })).toEqual({ status: "invalid" });
    expect(estimateListPriceForFinal({ finalPrice: 200, effectiveDiscountPercent: 100, nonDiscountable: 0 })).toEqual({ status: "invalid" });
    expect(estimateListPriceForFinal({ finalPrice: 100, effectiveDiscountPercent: 20, nonDiscountable: 110 })).toEqual({ status: "exempt-over-target" });
    expect(estimateListPriceForFinal({ finalPrice: 10000, effectiveDiscountPercent: 99, nonDiscountable: 0 })).toEqual({ status: "unreachable" });
  });
});
