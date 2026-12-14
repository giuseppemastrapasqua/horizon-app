import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { z } from "zod";
import { fetchVrboPilotObservation, validVrboPilotDates, type VrboPilotObservation, type VrboPilotRequest } from "../lib/revenue/providers/serpapi-vrbo-pilot";

const pilotFormat = "horizon-vrbo-pilot-v1";
const previousFile = z.object({
  format: z.literal(pilotFormat),
  observations: z.array(z.object({
    status: z.string(), propertyId: z.string(), adults: z.number(), checkIn: z.string(), checkOut: z.string(),
    totalCents: z.number().int().positive().optional(), searchId: z.string().optional(),
    capturedAt: z.string().datetime().optional(), taxAndFeeBasis: z.string().optional(),
  })).max(16),
});

function parseIds(raw: string | undefined) {
  const ids = raw?.split(",").map((id) => id.trim()) ?? [];
  return ids.length >= 3 && ids.length <= 8 && ids.every((id) => /^\d{4,20}$/.test(id)) && new Set(ids).size === ids.length ? ids : null;
}

function compareObservations(observations: VrboPilotObservation[], previous: z.infer<typeof previousFile>) {
  return observations.map((current) => {
    const key = { propertyId: current.propertyId, adults: current.adults };
    const matches = previous.observations.filter((prior) => prior.propertyId === current.propertyId && prior.adults === current.adults &&
      prior.checkIn === current.checkIn && prior.checkOut === current.checkOut);
    const [prior] = matches;
    if (matches.length !== 1 || current.status !== "price-observed" || prior.status !== "price-observed" ||
      !prior.capturedAt || !prior.searchId || !prior.totalCents || prior.taxAndFeeBasis !== "included" || current.taxAndFeeBasis !== "included") {
      return { ...key, status: "not-comparable" };
    }
    const elapsedMinutes = Math.floor((Date.parse(current.capturedAt) - Date.parse(prior.capturedAt)) / 60_000);
    if (current.searchId === prior.searchId || elapsedMinutes < 60) return { ...key, status: "too-close", elapsedMinutes };
    return { ...key, status: "observed-difference", elapsedMinutes, previousCents: prior.totalCents,
      currentCents: current.totalCents, differenceCents: current.totalCents - prior.totalCents };
  });
}

function help() {
  console.log("npm run revenue:vrbo-pilot -- --check-in YYYY-MM-DD --check-out YYYY-MM-DD --for-4 ID1,ID2,ID3 --for-8 ID1,ID2,ID3 [--out FILE] [--previous FILE]");
  console.log("Una lettura per ID e occupazione. Configura SERPAPI_API_KEY nell’ambiente o in .env.local. Nessun accesso a Horizon, ai prezzi OTA o alle notifiche.");
}

async function main() {
  const { values } = parseArgs({ options: {
    help: { type: "boolean" }, "check-in": { type: "string" }, "check-out": { type: "string" },
    "for-4": { type: "string" }, "for-8": { type: "string" }, out: { type: "string" }, previous: { type: "string" },
  } });
  if (values.help) return help();
  const checkIn = values["check-in"] ?? "";
  const checkOut = values["check-out"] ?? "";
  const ids4 = parseIds(values["for-4"]);
  const ids8 = parseIds(values["for-8"]);
  if (!ids4 || !ids8 || !validVrboPilotDates(checkIn, checkOut)) throw new Error("Indica date valide e da 3 a 8 ID Vrbo distinti per occupazione.");
  if (values.out && existsSync(values.out)) throw new Error("Scegli un file di uscita nuovo.");
  let previous: z.infer<typeof previousFile> | null = null;
  if (values.previous) {
    try { previous = previousFile.parse(JSON.parse((await readFile(values.previous, "utf8")).replace(/^\uFEFF/, ""))); }
    catch { throw new Error("Il file precedente non è una rilevazione di questo pilota."); }
  }
  if (!process.env.SERPAPI_API_KEY?.trim() && existsSync(".env.local")) process.loadEnvFile?.(".env.local");
  const apiKey = process.env.SERPAPI_API_KEY?.trim();
  if (!apiKey) throw new Error("Manca SERPAPI_API_KEY. Non è stata inviata alcuna richiesta.");

  const requests: VrboPilotRequest[] = [
    ...ids4.map((propertyId) => ({ propertyId, adults: 4 as const, checkIn, checkOut })),
    ...ids8.map((propertyId) => ({ propertyId, adults: 8 as const, checkIn, checkOut })),
  ];
  const observations: VrboPilotObservation[] = [];
  for (const request of requests) {
    const observation = await fetchVrboPilotObservation(request, apiKey);
    observations.push(observation);
    if (observation.status === "not-verified" && (observation.reason === "access" || observation.reason === "limit")) break;
  }

  const output = JSON.stringify({ format: pilotFormat, provider: "SerpApi / Vrbo", currency: "EUR", checkIn, checkOut,
    plannedRequests: requests.length, attemptedRequests: observations.length, observations,
    comparison: previous ? compareObservations(observations, previous) : null,
    note: "Prezzi pubblicati osservati. Condizioni di cancellazione non verificate. Nessun avviso attivato e nessuna tariffa modificata.",
  }, null, 2);
  if (values.out) await writeFile(values.out, `${output}\n`, { flag: "wx", encoding: "utf8" });
  console.log(output);
  if (observations.some((observation) => observation.status !== "price-observed")) process.exitCode = 1;
}

main().catch((error: unknown) => {
  const safeMessages = ["Indica date valide e da 3 a 8 ID Vrbo distinti per occupazione.", "Scegli un file di uscita nuovo.",
    "Il file precedente non è una rilevazione di questo pilota.", "Manca SERPAPI_API_KEY. Non è stata inviata alcuna richiesta."];
  console.error(error instanceof Error && safeMessages.includes(error.message) ? error.message : "Prova non completata. Controlla parametri, configurazione locale e file di uscita.");
  process.exitCode = 1;
});
