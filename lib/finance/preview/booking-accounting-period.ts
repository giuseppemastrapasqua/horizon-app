import type { Prisma } from "@prisma/client";

type BookingAccountingPeriodInput = {
  monthStart: Date;
  nextMonthStart: Date;
};

export const bookingRevenueEligibilityWhere = {
  bookingStatus: { not: "CANCELLED" },
  guestName: { not: "CLOSED" },
} satisfies Prisma.BookingWhereInput;

export function bookingAccountingDate(booking: {
  accountingMonth?: Date | null;
  checkOut: Date;
}) {
  return booking.accountingMonth ?? booking.checkOut;
}

export function buildBookingAccountingPeriodWhere({
  monthStart,
  nextMonthStart,
}: BookingAccountingPeriodInput): Prisma.BookingWhereInput {
  const range = { gte: monthStart, lt: nextMonthStart };
  return {
    OR: [
      { accountingMonth: range },
      { accountingMonth: null, checkOut: range },
    ],
  };
}

// Keep the pre-existing display fallback for historical reports without a saved detail.
// It must never be used to calculate new reports or dashboard totals.
export function buildLegacyBookingAccountingPeriodWhere({
  monthStart,
  nextMonthStart,
}: BookingAccountingPeriodInput): Prisma.BookingWhereInput {
  return {
    OR: [
      { accountingMonth: { gte: monthStart, lt: nextMonthStart } },
      {
        accountingMonth: null,
        channel: "BOOKING" as const,
        checkOut: {
          gte: monthStart,
          lt: nextMonthStart,
        },
      },
      {
        accountingMonth: null,
        channel: {
          not: "BOOKING" as const,
        },
        checkIn: {
          gte: monthStart,
          lt: nextMonthStart,
        },
      },
    ],
  };
}
