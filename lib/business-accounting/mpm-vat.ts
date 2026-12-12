import type { ForecastMonth } from "@/lib/finance/admin-monthly-forecast";
/** Use the amounts calculated from the property settings, not a second VAT rate. */
export function companyMpmAmounts(row: Pick<ForecastMonth, "management" | "managementVat">) {
  const net = Math.round(row.management * 100);
  const vat = Math.round(row.managementVat * 100);
  return { gross: net + vat, vat, net };
}
