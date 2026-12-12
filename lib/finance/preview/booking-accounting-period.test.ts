import { describe, expect, it } from "vitest";

import { bookingAccountingDate, buildBookingAccountingPeriodWhere, buildLegacyBookingAccountingPeriodWhere } from "./booking-accounting-period";

describe("buildBookingAccountingPeriodWhere", () => {
  const monthStart = new Date("2026-09-01T00:00:00.000Z");
  const nextMonthStart = new Date("2026-10-01T00:00:00.000Z");

  it("usa il check-out per tutti i canali e rispetta la competenza esplicita", () => {
    const range = { gte: monthStart, lt: nextMonthStart };
    expect(buildBookingAccountingPeriodWhere({ monthStart, nextMonthStart })).toEqual({
      OR: [{ accountingMonth: range }, { accountingMonth: null, checkOut: range }],
    });
  });

  it("attribuisce un soggiorno a cavallo d'anno una sola volta, dopo il check-out", () => {
    const checkOut = new Date("2027-01-01T00:00:00.000Z");
    const december = new Date("2026-12-01T00:00:00.000Z");
    expect(bookingAccountingDate({ checkOut, accountingMonth: null })).toBe(checkOut);
    expect(bookingAccountingDate({ checkOut, accountingMonth: december })).toBe(december);
  });

  it("conserva il filtro precedente solo per il dettaglio storico indicativo", () => {
    expect(
      buildLegacyBookingAccountingPeriodWhere({
        monthStart,
        nextMonthStart,
      })
    ).toEqual({
      OR: [
        { accountingMonth: { gte: monthStart, lt: nextMonthStart } },
        {
          accountingMonth: null,
          channel: "BOOKING",
          checkOut: {
            gte: monthStart,
            lt: nextMonthStart,
          },
        },
        {
          accountingMonth: null,
          channel: {
            not: "BOOKING",
          },
          checkIn: {
            gte: monthStart,
            lt: nextMonthStart,
          },
        },
      ],
    });
  });
});
