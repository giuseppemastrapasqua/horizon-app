export type StayQuote = {listing: string; gross: number};
export type StayQuoteInput = {
  gross: number; nights: number; guests: number; maxGuests: number;
  otaPercent: number | null; cleaning: number | null; managementPercent: number | null;
  managementVatMode: "NONE" | "INCLUDED" | "EXCLUDED" | null;
  managementVatPercent: number | null;
  comparableBasisConfirmed?: boolean; quotes?: StayQuote[];
};
type StayPricingInput = Omit<StayQuoteInput, "gross" | "quotes" | "comparableBasisConfirmed">;
export type StayTargetInput = StayPricingInput & { targetOwner: number };
type StayOccupancy = Pick<StayPricingInput, "nights" | "guests" | "maxGuests">;

const MAX_GROSS_EUR = 100_000;
const validAmount = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= MAX_GROSS_EUR;
const validRate = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100;
const cents = (value: number) => Math.round((value + Number.EPSILON) * 100);

function validStay({ nights, guests, maxGuests }: StayOccupancy) {
  return Number.isInteger(nights) && nights >= 1 && nights <= 90 &&
    Number.isInteger(guests) && guests >= 1 && Number.isInteger(maxGuests) && guests <= maxGuests;
}

function readFees(input: StayPricingInput) {
  const { cleaning, otaPercent, managementPercent, managementVatMode, managementVatPercent } = input;
  if (!validAmount(cleaning) || !validRate(otaPercent) || !validRate(managementPercent)) return null;
  if (managementVatMode !== "NONE" && managementVatMode !== "INCLUDED" && managementVatMode !== "EXCLUDED") return null;
  if (managementVatMode !== "NONE" && !validRate(managementVatPercent)) return null;
  return {
    cleaning: cents(cleaning), otaPercent, managementPercent,
    extraVatPercent: managementVatMode === "EXCLUDED" ? (managementVatPercent ?? 0) : 0,
  };
}

type Fees = NonNullable<ReturnType<typeof readFees>>;
function baseAfterCosts(gross: number, fees: Fees) {
  const ota = Math.round(gross * fees.otaPercent / 100);
  return { ota, base: gross - ota - fees.cleaning };
}

function ownerBreakdown(gross: number, nights: number, fees: Fees) {
  const { ota, base } = baseAfterCosts(gross, fees);
  const nominal = Math.round(Math.max(0, base) * fees.managementPercent / 100);
  const management = nominal + Math.round(nominal * fees.extraVatPercent / 100);
  const owner = base - management;
  return { ota, cleaning: fees.cleaning, management, owner, perNight: Math.round(owner / nights) };
}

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

export function parseStayDiscountPercent(raw: string): number | null {
  const value = raw.trim().replace(/\s*%$/, "");
  if (!/^\d{1,3}(?:[.,]\d{1,2})?$/.test(value)) return null;
  const percent = Number(value.replace(",", "."));
  return percent < 100 ? percent : null;
}

export function simulateStay(input: StayQuoteInput) {
  if (!validStay(input) || !validAmount(input.gross) || cents(input.gross) <= 0) return { status: "invalid" } as const;
  const gross = cents(input.gross);
  const fees = readFees(input);
  const net = fees ? ownerBreakdown(gross, input.nights, fees) : null;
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

export function estimateGrossForOwnerTarget(input: StayTargetInput) {
  if (!validStay(input) || !validAmount(input.targetOwner) || cents(input.targetOwner) <= 0) return { status: "invalid" } as const;
  const fees = readFees(input);
  if (!fees) return { status: "missing-fees" } as const;
  const target = cents(input.targetOwner);
  const effectiveRate = fees.managementPercent * (100 + fees.extraVatPercent) / 10_000;
  if (fees.otaPercent === 100 || effectiveRate >= 1) return { status: "unreachable" } as const;

  const prudent = fees.extraVatPercent > 0 && fees.managementPercent > 0;
  const ownerForSearch = (gross: number) => {
    if (!prudent) return ownerBreakdown(gross, input.nights, fees).owner;
    // Rounding management and its additional VAT separately can reduce the net by a cent
    // when the gross rises. Use a monotone lower bound on that net for the search.
    const { base } = baseAfterCosts(gross, fees);
    if (base <= 0) return base;
    const upperManagement = Math.ceil(base * effectiveRate) + 1;
    return base - upperManagement;
  };

  let low = 1;
  let high = cents(MAX_GROSS_EUR);
  if (ownerForSearch(high) < target) return { status: "unreachable" } as const;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (ownerForSearch(mid) >= target) high = mid;
    else low = mid + 1;
  }
  const net = ownerBreakdown(low, input.nights, fees);
  if (net.owner < target) return { status: "unreachable" } as const;
  return {
    status: "ok", target, gross: low, averagePerNight: Math.round(low / input.nights),
    owner: net.owner, prudent,
  } as const;
}

export function estimateListPriceForFinal({ finalPrice, effectiveDiscountPercent, nonDiscountable }: {
  finalPrice: number;
  effectiveDiscountPercent: number;
  nonDiscountable: number;
}) {
  if (!validAmount(finalPrice) || cents(finalPrice) <= 0 || !validAmount(nonDiscountable) ||
    !validRate(effectiveDiscountPercent) || effectiveDiscountPercent >= 100) return { status: "invalid" } as const;
  const discountBasisPoints = Math.round(effectiveDiscountPercent * 100);
  if (discountBasisPoints >= 10_000) return { status: "invalid" } as const;

  const target = cents(finalPrice);
  const exempt = cents(nonDiscountable);
  if (exempt > target) return { status: "exempt-over-target" } as const;
  // The guest total is nondecreasing by steps of zero or one cent. Rounding the
  // deduction up at ties avoids promising more than the simulated final price.
  const finalForList = (list: number) => list - Math.round((list - exempt) * discountBasisPoints / 10_000);
  let low = target;
  let high = cents(MAX_GROSS_EUR);
  if (finalForList(high) < target) return { status: "unreachable" } as const;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (finalForList(mid) >= target) high = mid;
    else low = mid + 1;
  }
  return { status: "ok", listPrice: low, finalPrice: target, deduction: low - target } as const;
}

export function estimateNightlyBase(input: StayOccupancy & {
  listPrice: number;
  baseGuests: number;
  extraGuestPerNight: number;
  separateStayCharge: number;
}) {
  const { listPrice, nights, guests, baseGuests, maxGuests, extraGuestPerNight, separateStayCharge } = input;
  if (!validStay(input) || !Number.isInteger(baseGuests) || baseGuests < 1 || baseGuests > maxGuests ||
    !validAmount(listPrice) || cents(listPrice) <= 0 || !validAmount(extraGuestPerNight) ||
    !validAmount(separateStayCharge)) return { status: "invalid" } as const;
  if (guests < baseGuests) return { status: "below-base-occupancy" } as const;

  const desiredList = cents(listPrice);
  const extraGuestCount = guests - baseGuests;
  const extraGuestsTotal = extraGuestCount * cents(extraGuestPerNight) * nights;
  const separateCharge = cents(separateStayCharge);
  const baseStay = desiredList - extraGuestsTotal - separateCharge;
  if (baseStay <= 0) return { status: "no-base-amount" } as const;

  // Use one uniform nightly price, rounding up so the reconstructed list total does not undershoot.
  const nightly = Math.ceil(baseStay / nights);
  const reconstructedList = nightly * nights + extraGuestsTotal + separateCharge;
  if (reconstructedList > cents(MAX_GROSS_EUR)) return { status: "unreachable" } as const;
  return {
    status: "ok", baseGuests, extraGuestCount, nightly, extraGuestsTotal, separateCharge,
    reconstructedList, roundingDifference: reconstructedList - desiredList,
  } as const;
}
