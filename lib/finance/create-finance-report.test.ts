import { beforeEach, describe, expect, it, vi } from "vitest";

import { CommissionInvoicePrerequisiteError } from "@/lib/invoices/commission-invoice-errors";
import { createReportBookingSnapshot } from "./report-booking-snapshot";

const buildFinancePreviewMock = vi.hoisted(() => vi.fn());
const getPropertyOtaCommissionByChannelMock = vi.hoisted(() => vi.fn());
const propertyFindUniqueMock = vi.hoisted(() => vi.fn());
const transactionMock = vi.hoisted(() => vi.fn());
const financeReportCreateMock = vi.hoisted(() => vi.fn());
const savedReportsMock = vi.hoisted(() => vi.fn());
const auditLogMock = vi.hoisted(() => vi.fn());
const upsertCommissionInvoiceDraftMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/finance/preview", () => ({
  buildFinancePreview: buildFinancePreviewMock,
}));

vi.mock("@/lib/finance/get-property-ota-commissions", () => ({
  getPropertyOtaCommissionByChannel: getPropertyOtaCommissionByChannelMock,
  resolveOtaCommissionPercent: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    financeReport: { findMany: savedReportsMock },
    property: {
      findUnique: propertyFindUniqueMock,
    },
    $transaction: transactionMock,
  },
}));

vi.mock("@/services/audit/AuditService", () => ({
  AuditService: {
    log: auditLogMock,
  },
}));

vi.mock("@/lib/invoices/upsert-commission-invoice-draft", () => ({
  upsertCommissionInvoiceDraft: upsertCommissionInvoiceDraftMock,
}));

import { createFinanceReport } from "./create-finance-report";

const referenceMonth = new Date("2026-09-01T00:00:00.000Z");

const report = {
  id: "report-1",
  propertyId: "property-1",
  ownerId: "owner-1",
  formulaId: null,
  createdById: null,
  referenceMonth,
  title: "Rendiconto Test property · Settembre 2026",
  currency: "EUR",
  grossRevenue: 0,
  finalAmount: 0,
  formulaName: "Horizon Standard",
  rules: [],
};

describe("createFinanceReport", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    savedReportsMock.mockResolvedValue([]);

    buildFinancePreviewMock.mockResolvedValue({
      property: {
        id: "property-1",
        name: "Test property",
        address: "Via Test 1",
        city: "Test",
        zone: null,
        cleaningCost: 0,
        owner: {
          id: "owner-1",
          fullName: "Test Owner",
          email: "owner@example.com",
        },
        bookings: [],
      },
      owner: {
        id: "owner-1",
        fullName: "Test Owner",
        email: "owner@example.com",
      },
      bookings: [],
      formula: null,
      referenceMonth,
      nextMonthStart: new Date("2026-10-01T00:00:00.000Z"),
      grossRevenue: 0,
      totalNights: 0,
      currency: "EUR",
      calculation: null,
    });

    propertyFindUniqueMock.mockResolvedValue({
      cleaningCost: 0,
      propertyManagementCommissionPercent: 20,
      propertyManagementCommissionVatPercent: 0,
      propertyManagementCommissionVatMode: "NONE",
    });

    getPropertyOtaCommissionByChannelMock.mockResolvedValue(new Map());

    financeReportCreateMock.mockResolvedValue(report);

    transactionMock.mockImplementation(async (callback) =>
      callback({
        financeReportRule: {
          deleteMany: vi.fn(),
        },
        financeReport: {
          create: financeReportCreateMock,
          update: vi.fn(),
        },
      }),
    );

    auditLogMock.mockResolvedValue(undefined);
  });

  it("mantiene valido il rendiconto quando manca un prerequisito fiscale della fattura", async () => {
    upsertCommissionInvoiceDraftMock.mockRejectedValue(
      new CommissionInvoicePrerequisiteError({
        code: "OWNER_BILLING_PROFILE_MISSING",
        message: "Profilo fiscale del proprietario non configurato.",
      }),
    );

    await expect(
      createFinanceReport({
        propertyId: "property-1",
        referenceMonth,
      }),
    ).resolves.toMatchObject({
      id: "report-1",
      propertyId: "property-1",
    });

    expect(upsertCommissionInvoiceDraftMock).toHaveBeenCalledOnce();
    expect(financeReportCreateMock).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ formulaSnapshot: expect.objectContaining({
        bookingAccountingPolicy: "CHECKOUT_V1",
        bookingDetail: { version: 1, bookings: [] },
      }) }),
    }));
  });

  it("non genera una seconda quota se il soggiorno è già nel dettaglio salvato di un altro mese", async () => {
    const stay = {
      id: "cross-month",
      checkIn: new Date("2026-08-31T00:00:00Z"),
      checkOut: new Date("2026-09-02T00:00:00Z"),
      nights: 2,
      guests: 2,
      channel: "AIRBNB",
      currency: "EUR",
    };
    const preview = await buildFinancePreviewMock();
    buildFinancePreviewMock.mockResolvedValueOnce({ ...preview, bookings: [stay] });
    const bookingDetail = createReportBookingSnapshot([stay], [{
      grossBooking: 200, otaCommission: 30, cleaningCost: 60, grossProperty: 110,
      managementCommission: 22, managementCommissionTaxableBase: 22,
      managementCommissionVat: 0, managementCommissionTotal: 22, taxAmount: null,
      otherAmount: null, netProperty: 88,
    }]);
    savedReportsMock.mockResolvedValueOnce([{
      referenceMonth: new Date("2026-08-01T00:00:00Z"),
      formulaSnapshot: { bookingDetail },
    }]);
    await expect(createFinanceReport({ propertyId: "property-1", referenceMonth }))
      .rejects.toThrow("già nel rendiconto del 2026-08");
    expect(transactionMock).not.toHaveBeenCalled();
    expect(upsertCommissionInvoiceDraftMock).not.toHaveBeenCalled();
  });

  it("propaga gli errori inattesi della generazione fattura", async () => {
    upsertCommissionInvoiceDraftMock.mockRejectedValue(
      new Error("Errore database inatteso."),
    );

    await expect(
      createFinanceReport({
        propertyId: "property-1",
        referenceMonth,
      }),
    ).rejects.toThrow("Errore database inatteso.");
  });
});
