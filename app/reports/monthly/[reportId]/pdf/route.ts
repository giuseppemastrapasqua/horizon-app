import { ownerShareKey, ownerQuotaReports } from "@/lib/owners/revenue-share-access";
import { readRevenueSplit, recipientIndex, splitFinancePdf } from "@/lib/finance/report-revenue-split";
import { readReportBookingSnapshot } from "@/lib/finance/report-booking-snapshot";
import { ownerBookingLabel } from "@/lib/owners/portal-policy";
import {
  buildFinanceReportPdf,
  type FinanceReportPdfInput,
} from "@/lib/pdf/finance-report";

import { prisma } from "@/lib/prisma";
import { buildLegacyBookingAccountingPeriodWhere } from "@/lib/finance/preview/booking-accounting-period";
import { requirePropertyAccess, requireUser } from "@/lib/auth/guards";

import {
  getPropertyOtaCommissionByChannel,
  resolveOtaCommissionPercent,
} from "@/lib/finance/get-property-ota-commissions";

import {
  buildBookingFinanceBreakdown,
} from "@/lib/finance/calculations/build-booking-finance-breakdown";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{
    reportId: string;
  }>;
};

export async function GET(
  _request: Request,
  context: RouteContext
) {
  const user = await requireUser();
  if (!["SUPER_ADMIN", "MANAGER", "FINANCE_ADMIN", "OWNER"].includes(user.role)) return new Response("Accesso non autorizzato.", { status: 403 });
  const { reportId } = await context.params;

  const normalizedReportId =
    reportId.trim();

  if (!normalizedReportId) {
    return new Response(
      "Identificativo rendiconto non valido.",
      {
        status: 400,
      }
    );
  }

  const report =
    await prisma.financeReport.findUnique({
      where: {
        id: normalizedReportId,
      },

      select: {
        id: true,
        title: true,
        referenceMonth: true,
        currency: true,
        grossRevenue: true,
        finalAmount: true,
        formulaId: true,
        formulaName: true,
        formulaSnapshot: true,
        createdAt: true,

        adjustments: {
          orderBy: {
            createdAt: "asc",
          },

          select: {
            id: true,
            description: true,
            amount: true,
          },
        },

        property: {
          select: {
            id: true,
            name: true,
            address: true,
            city: true,
            zone: true,
            f24Percent: true,
            cleaningCost: true,
            propertyManagementCommissionPercent: true,
            propertyManagementCommissionVatPercent: true,
            propertyManagementCommissionVatMode: true,
          },
        },

        owner: {
          select: {
            fullName: true,
            email: true,
            phone: true,
          },
        },

        createdBy: {
          select: {
            fullName: true,
          },
        },

        rules: {
          orderBy: {
            order: "asc",
          },

          select: {
            id: true,
            order: true,
            ruleName: true,
            operation: true,
            category: true,
            calculatedAmount: true,
                      },
        },
      },
    });

  if (!report) {
    return new Response(
      "Rendiconto non trovato.",
      {
        status: 404,
      }
    );
  }

  const allowedQuota = user.role === "OWNER" && (await ownerQuotaReports(user.id)).some(r => r.id === report.id);
  try {
    if (!allowedQuota) await requirePropertyAccess(report.property.id);
  } catch (error) {
    if (error instanceof Error && error.message === "Accesso alla struttura non autorizzato.") {
      return new Response("Rendiconto non trovato.", { status: 404 });
    }
    throw error;
  }

  const monthStart = new Date(
    Date.UTC(
      report.referenceMonth.getUTCFullYear(),
      report.referenceMonth.getUTCMonth(),
      1
    )
  );

  const nextMonthStart = new Date(
    Date.UTC(
      report.referenceMonth.getUTCFullYear(),
      report.referenceMonth.getUTCMonth() + 1,
      1
    )
  );

  const savedBookings = readReportBookingSnapshot(report.formulaSnapshot);
  const bookings = savedBookings ?? (
    await prisma.booking.findMany({
      where: {
        propertyId: report.property.id,

        bookingStatus: { not: "CANCELLED" },
        ...buildLegacyBookingAccountingPeriodWhere({
          monthStart,
          nextMonthStart,
        }),
      },

      orderBy: [
        {
          checkIn: "asc",
        },
        {
          guestName: "asc",
        },
      ],

      select: {
        id: true,
        guestName: true,
        checkIn: true,
        checkOut: true,
        nights: true,
        guests: true,
        channel: true,
        grossAmount: true,
        currency: true,
      },
    }));

  const otaCommissionByChannel = savedBookings ? new Map() :
    await getPropertyOtaCommissionByChannel(
      report.property.id,
    );

  const bookingBreakdowns =
    await Promise.all(
      bookings.map(
        async (booking) => {
          const breakdown = savedBookings?.find((item) => item.id === booking.id)?.breakdown ??
            await buildBookingFinanceBreakdown({
              formulaId:
                report.formulaId ?? null,

              grossRevenue:
                Number(
                  booking.grossAmount
                ),

              cleaningCost:
                Number(
                  report.property.cleaningCost
                ),

              propertyManagementCommissionPercent:
                Number(
                  report.property.propertyManagementCommissionPercent
                ),

              propertyManagementCommissionVatPercent:
                Number(
                  report.property.propertyManagementCommissionVatPercent
                ),

              propertyManagementCommissionVatMode:
                report.property.propertyManagementCommissionVatMode,

              otaCommissionPercent:
                resolveOtaCommissionPercent({
                  channel:
                    booking.channel,

                  commissions:
                    otaCommissionByChannel,
                }),

              f24Percent: Number(report.property.f24Percent ?? 21),
              currency:
                booking.currency,

              channel:
                booking.channel,
            });

          return {
            bookingId:
              booking.id,

            ...breakdown,
          };
        },
      ),
    );
  const bookingBreakdownById =
    new Map(
      bookingBreakdowns.map(
        (item) => [
          item.bookingId,
          item,
        ],
      ),
    );
  const financeReportTemplate =
    await prisma.financeReportTemplate.findFirst({
      where: {
        OR: [
          {
            propertyId:
              report.property.id,
          },
          {
            isDefault: true,
            propertyId: null,
          },
        ],
      },

      orderBy: [
        {
          propertyId: "desc",
        },
        {
          isDefault: "desc",
        },
      ],

      select: {
        name: true,
        headerTitle: true,
        primaryColor: true,
        logoUrl: true,
        footerText: true,
        showBookingDetails: true,
        showOtaCommissions: true,
        showCleaningCosts: true,
        showManagementFees: true,
        showTaxes: true,
        showManualAdjustments: true,
        showCategorySummary: true,
      },
    });

  const resolvedPdfTemplate = {
    name:
      financeReportTemplate?.name ??
      "Rendiconto Horizon",

    headerTitle:
      financeReportTemplate?.headerTitle ??
      "Rendiconto proprietario",

    primaryColor:
      financeReportTemplate?.primaryColor ??
      "#2563EB",

    logoUrl:
      financeReportTemplate?.logoUrl ??
      null,

    footerText:
      financeReportTemplate?.footerText ??
      null,

    showBookingDetails:
      financeReportTemplate?.showBookingDetails ??
      true,

    showOtaCommissions:
      financeReportTemplate?.showOtaCommissions ??
      true,

    showCleaningCosts:
      financeReportTemplate?.showCleaningCosts ??
      true,

    showManagementFees:
      financeReportTemplate?.showManagementFees ??
      true,

    showTaxes:
      financeReportTemplate?.showTaxes ??
      true,

    showManualAdjustments:
      financeReportTemplate?.showManualAdjustments ??
      true,

    showCategorySummary:
      financeReportTemplate?.showCategorySummary ??
      true,
  };
  const pdfInput: FinanceReportPdfInput = {
    template: { ...resolvedPdfTemplate,
      ...(!savedBookings ? {
        footerText: [
          "Totali salvati. Dettaglio ricostruito da prenotazioni e impostazioni attuali; può differire dal rendiconto originario.",
          resolvedPdfTemplate.footerText,
        ].filter(Boolean).join(" "),
      } : {}),
    },

    title: report.title,
    referenceMonth:
      report.referenceMonth,
    currency: report.currency,
    grossRevenue: Number(
      report.grossRevenue
    ),
    finalAmount: Number(
      report.finalAmount
    ),
    formulaName:
      report.formulaName,
    createdAt: report.createdAt,

    adjustments:
      report.adjustments.map(
        (adjustment) => ({
          id:
            adjustment.id,

          description:
            adjustment.description,

          amount:
            Number(
              adjustment.amount
            ),
        }),
      ),

    property: {
      name: report.property.name,
      address:
        report.property.address,
      city: report.property.city,
      zone: report.property.zone,
    },

    owner: {
      fullName:
        report.owner.fullName,
      email: report.owner.email,
      phone: report.owner.phone,
    },

    createdBy: report.createdBy
      ? {
          fullName:
            report.createdBy.fullName,
        }
      : null,

    bookings: bookings.map(
      (booking) => {
        const breakdown =
          bookingBreakdownById.get(
            booking.id
          );

        return {
          id:
            booking.id,

          guestName:
            user.role === "OWNER" ? ownerBookingLabel(booking.id) : booking.guestName,

          checkIn:
            booking.checkIn,

          checkOut:
            booking.checkOut,

          nights:
            booking.nights,

          guests:
            booking.guests,

          channel:
            booking.channel,

          currency:
            booking.currency,

          grossBooking:
            breakdown?.grossBooking ??
            Number(
              booking.grossAmount
            ),

          otaCommission:
            breakdown?.otaCommission ??
            null,

          cleaningCost:
            breakdown?.cleaningCost ??
            Number(
              report.property.cleaningCost
            ),

          grossProperty:
            breakdown?.grossProperty ??
            null,

          managementCommission:
            breakdown?.managementCommission ??
            null,

          managementCommissionTaxableBase:
            breakdown?.managementCommissionTaxableBase ??
            null,

          managementCommissionVat:
            breakdown?.managementCommissionVat ??
            null,

          managementCommissionTotal:
            breakdown?.managementCommissionTotal ??
            null,

          taxAmount:
            breakdown?.taxAmount ??
            null,

          otherAmount:
            breakdown?.otherAmount ??
            null,

          netProperty:
            breakdown?.netProperty ??
            null,
        };
      }
    ),

    rules: report.rules.map((rule) => ({
  id: rule.id,
  order: rule.order,
  ruleName: rule.ruleName,
  operation: rule.operation,
  category: rule.category,
  calculatedAmount: Number(
    rule.calculatedAmount
  ),
})),
  };


  const requestedShareKey = new URL(_request.url).searchParams.get("share");
  const ownShareKey = user.role === "OWNER" ? ownerShareKey(report.formulaSnapshot, report.referenceMonth, user.id) : null;
  if (user.role === "OWNER" && requestedShareKey && requestedShareKey !== ownShareKey) return new Response("Quota non disponibile.", {status:404});
  const shareKey = user.role === "OWNER" ? ownShareKey : requestedShareKey;
  const split = readRevenueSplit(report.formulaSnapshot, report.referenceMonth);
  const shareIndex = shareKey ? recipientIndex(split, shareKey) : -1;
  if (shareKey && (!split || shareIndex < 0)) return new Response("Quota non disponibile.", { status: 404 });

  const pdfBytes =
    await buildFinanceReportPdf(
      shareKey && split ? splitFinancePdf(pdfInput, split, shareIndex) : pdfInput
    );

  const filename =
    (shareKey ? `quota-${shareKey}-` : "") + createPdfFilename({
      propertyName:
        report.property.name,
      referenceMonth:
        report.referenceMonth,
    });

  return new Response(
    Buffer.from(pdfBytes),
    {
      status: 200,

      headers: {
        "Content-Type":
          "application/pdf",

        "Content-Disposition":
          `attachment; filename="${filename}"`,

        "Cache-Control":
          "private, no-store",
      },
    }
  );
}

function createPdfFilename({
  propertyName,
  referenceMonth,
}: {
  propertyName: string;
  referenceMonth: Date;
}) {
  const month = String(
    referenceMonth.getUTCMonth() +
      1
  ).padStart(2, "0");

  const year =
    referenceMonth.getUTCFullYear();

  const safePropertyName =
    propertyName
      .normalize("NFD")
      .replace(
        /[\u0300-\u036f]/g,
        ""
      )
      .replace(
        /[^a-zA-Z0-9]+/g,
        "-"
      )
      .replace(/^-+|-+$/g, "")
      .toLowerCase();

  return (
    `rendiconto-${
      safePropertyName ||
      "immobile"
    }` +
    `-${year}-${month}.pdf`
  );
}

























