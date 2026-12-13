"use client";

import { useState, type FormEvent } from "react";
import {
  estimateGrossForOwnerTarget, estimateListPriceForFinal, parseStayDiscountPercent,
  parseStayQuoteAmount, simulateStay, type StayQuoteInput,
} from "@/lib/revenue/control/simulate-stay";

type Props = {
  maxGuests: number;
  cleaning: number;
  managementPercent: number;
  managementVatPercent: number;
  managementVatMode: StayQuoteInput["managementVatMode"];
  channels: { channel: string; percent: number }[];
};

const euro = (value: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" }).format(value / 100);
const field = "w-full rounded-xl border border-white/20 bg-[#152330] p-2.5";
const label = "block space-y-1 text-sm";
function param(data: FormData, key: string, limit = 80) {
  const value = data.get(key);
  return typeof value === "string" && value.trim().length <= limit ? value.trim() : "";
}
function wholeNumber(text: string) {
  return /^\d{1,6}$/.test(text) ? Number(text) : NaN;
}

export function PricingQuotePanel({
  maxGuests, cleaning, managementPercent, managementVatPercent, managementVatMode, channels,
}: Props) {
  const [result, setResult] = useState<{
    quote: ReturnType<typeof simulateStay> | null;
    target: ReturnType<typeof estimateGrossForOwnerTarget> | null;
    promotion: {
      fromTarget: boolean;
      estimate: ReturnType<typeof estimateListPriceForFinal> | { status: "missing-final" };
    } | null;
  } | null>(null);
  const fields = [1, 2, 3];
  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const selected = channels.find(({channel}) => channel === param(data, "quoteChannel"));
    const grossText = param(data, "quoteGross");
    const targetText = param(data, "quoteTarget");
    const discountText = param(data, "quoteDiscount");
    const exemptText = param(data, "quoteExempt");
    const gross = parseStayQuoteAmount(grossText) ?? NaN;
    const pricing = {
      nights: wholeNumber(param(data, "quoteNights")),
      guests: wholeNumber(param(data, "quoteGuests")),
      maxGuests,
      cleaning,
      managementPercent,
      managementVatPercent,
      managementVatMode,
      otaPercent: selected?.percent ?? null,
    };
    const quote = grossText || !targetText ? simulateStay({
      ...pricing,
      gross,
      comparableBasisConfirmed: param(data, "quoteComparable") === "yes",
      quotes: fields.map(index => ({
        listing: param(data, "listing" + index),
        gross: parseStayQuoteAmount(param(data, "comp" + index)) ?? NaN,
      })),
    }) : null;
    const target = targetText ? estimateGrossForOwnerTarget({
      ...pricing,
      targetOwner: parseStayQuoteAmount(targetText) ?? NaN,
    }) : null;
    const finalPrice = target?.status === "ok" ? target.gross / 100 : quote?.status === "ok" ? gross : null;
    const promotion = discountText || exemptText ? {
      fromTarget: target?.status === "ok",
      estimate: finalPrice === null ? { status: "missing-final" } as const : estimateListPriceForFinal({
        finalPrice,
        effectiveDiscountPercent: parseStayDiscountPercent(discountText) ?? NaN,
        nonDiscountable: exemptText ? (parseStayQuoteAmount(exemptText) ?? NaN) : 0,
      }),
    } : null;
    setResult({ quote, target, promotion });
  }
  const netQuote = result?.quote;
  const targetQuote = result?.target;
  const promo = result?.promotion?.estimate;

  return <section className="mb-5 rounded-2xl border border-white/10 bg-white/[0.035] p-5">
    <h2 className="text-xl text-[#D8B367]">Simulatore del soggiorno</h2>
    <p className="mt-2 text-sm text-white/65">Parti dal prezzo totale pagato dall’ospite oppure dal netto che vuoi lasciare al proprietario prima delle imposte. Il calcolo avviene nel browser e non salva né pubblica tariffe.</p>
    <form method="post" onSubmit={onSubmit} onChange={() => setResult(null)} className="mt-4 space-y-4">
      <div className="grid gap-3 md:grid-cols-4">
        <label className={label}>Totale soggiorno €<input className={field} name="quoteGross" inputMode="decimal" placeholder="es. 1.200,50" aria-describedby="quote-amount-basis"/></label>
        <label className={label}>Notti<input className={field} name="quoteNights" type="number" min={1} max={90} defaultValue={2} required/></label>
        <label className={label}>Ospiti<input className={field} name="quoteGuests" type="number" min={1} max={maxGuests} defaultValue={Math.min(2, maxGuests)} required/></label>
        <label className={label}>Canale<select className={field} name="quoteChannel" defaultValue={channels[0]?.channel ?? ""}>
          {channels.length === 0 && <option value="">Commissione non configurata</option>}
          {channels.map(({channel, percent}) => <option key={channel} value={channel}>{channel} ({percent}%)</option>)}
        </select></label>
      </div>
      <p className="text-xs text-white/60" id="quote-amount-basis">Usa il prezzo finale pagato dall’ospite dopo gli sconti, comprese le pulizie se addebitate.</p>
      <details>
        <summary className="cursor-pointer text-[#D8B367]">Calcola il lordo da un netto obiettivo</summary>
        <label className={`${label} mt-3 max-w-xs`}>Netto obiettivo del soggiorno €<input className={field} name="quoteTarget" inputMode="decimal" placeholder="es. 800,00" /></label>
        <p className="mt-2 text-xs text-white/60">Importo per l’intero soggiorno, prima delle imposte. Puoi lasciare vuoto il totale soggiorno.</p>
      </details>
      <details>
        <summary className="cursor-pointer text-[#D8B367]">Calcola il listino prima degli sconti</summary>
        <div className="mt-3 grid gap-3 md:grid-cols-2">
          <label className={label}>Sconto effettivo %<input className={field} name="quoteDiscount" inputMode="decimal" placeholder="es. 20" /></label>
          <label className={label}>Quota non scontabile €<input className={field} name="quoteExempt" inputMode="decimal" placeholder="es. 70,00" /></label>
        </div>
        <p className="mt-2 text-xs text-white/60">Inserisci lo sconto complessivo effettivo, senza sommare le singole promozioni. Lascia vuota la quota se lo sconto si applica al totale. Se indichi anche un netto obiettivo valido, il listino parte dal lordo calcolato per quell’obiettivo.</p>
      </details>
      <details>
        <summary className="cursor-pointer text-[#D8B367]">Confronta tre offerte del mercato</summary>
        <p className="mt-2 text-sm text-white/65">Usa tre alloggi distinti e simili. Le offerte devono avere le stesse date, lo stesso numero di ospiti e condizioni confrontabili, incluse pulizie e cancellazione.</p>
        <div className="mt-3 grid gap-3 md:grid-cols-3">
          {fields.map(index => <fieldset className="space-y-2" key={index}><legend className="font-semibold">Offerta {index}</legend>
            <label className={label}>Nome o ID<input className={field} name={"listing" + index} maxLength={80}/></label>
            <label className={label}>Totale soggiorno €<input className={field} name={"comp" + index} inputMode="decimal"/></label>
          </fieldset>)}
        </div>
        <label className="mt-3 flex items-center gap-2 text-sm"><input name="quoteComparable" type="checkbox" value="yes"/>Ho verificato che le condizioni sono confrontabili</label>
      </details>
      <button type="submit" className="rounded-xl border border-white/20 px-5 py-2">Simula</button>
    </form>
    {netQuote?.status === "invalid" && <p role="status" className="mt-4 text-amber-200">Controlla il totale del soggiorno, la durata e il numero di ospiti.</p>}
    {netQuote?.status === "ok" && <div role="status" className="mt-4 space-y-2 text-sm">
      {netQuote.net ? <>
        <p>Netto stimato proprietario prima delle imposte <strong className="text-[#D8B367]">{euro(netQuote.net.owner)}</strong> · {euro(netQuote.net.perNight)} a notte</p>
        <p>OTA {euro(netQuote.net.ota)} · Pulizie {euro(netQuote.net.cleaning)} una sola volta · Gestione {euro(netQuote.net.management)}</p>
      </> : <p className="text-amber-200">Netto non calcolabile. Manca almeno un costo o una commissione valida nelle impostazioni.</p>}
      {netQuote.market ? <p>Mediana di {netQuote.market.count} offerte confrontabili {euro(netQuote.market.median)} · scarto del tuo lordo {euro(netQuote.market.difference)}</p>
        : <p>Mercato non confrontato. Servono tre offerte distinte a condizioni verificate.</p>}
    </div>}
    {targetQuote && <div role="status" className="mt-4 space-y-2 text-sm">
      {targetQuote.status === "ok" && <>
        <p>Lordo da proporre all’ospite <strong className="text-[#D8B367]">{euro(targetQuote.gross)}</strong> · media {euro(targetQuote.averagePerNight)} a notte</p>
        <p>Netto stimato {euro(targetQuote.owner)} · obiettivo {euro(targetQuote.target)} prima delle imposte</p>
        <p className="text-xs text-white/60">È il prezzo finale dopo gli sconti, non il prezzo di listino da caricare nel portale.{targetQuote.prudent ? " Include un margine per l’arrotondamento dell’IVA aggiunta." : ""}</p>
      </>}
      {targetQuote.status === "invalid" && <p className="text-amber-200">Controlla il netto obiettivo, la durata e il numero di ospiti.</p>}
      {targetQuote.status === "missing-fees" && <p className="text-amber-200">Lordo non calcolabile. Manca almeno un costo o una commissione valida nelle impostazioni.</p>}
      {targetQuote.status === "unreachable" && <p className="text-amber-200">Non è stato trovato un lordo entro il limite del simulatore di 100.000 € che raggiunga questo obiettivo con i costi impostati.</p>}
    </div>}
    {promo && <div role="status" className="mt-4 space-y-2 text-sm">
      {promo.status === "ok" && <>
        <p>Listino stimato prima degli sconti <strong className="text-[#D8B367]">{euro(promo.listPrice)}</strong></p>
        <p>Sconto stimato {euro(promo.deduction)} · prezzo finale {euro(promo.finalPrice)}{result?.promotion?.fromTarget ? " per il netto obiettivo" : " inserito"}</p>
        <p className="text-xs text-white/60">Stima per tutto il soggiorno, basata sulle condizioni che hai inserito. Verifica arrotondamenti e prezzo finale sul portale.</p>
      </>}
      {promo.status === "missing-final" && <p className="text-amber-200">Per calcolare il listino serve un totale soggiorno valido o un lordo calcolato da un netto obiettivo.</p>}
      {promo.status === "invalid" && <p className="text-amber-200">Inserisci uno sconto tra 0 e 99,99% e controlla la quota non scontabile.</p>}
      {promo.status === "exempt-over-target" && <p className="text-amber-200">La quota non scontabile non può superare il prezzo finale.</p>}
      {promo.status === "unreachable" && <p className="text-amber-200">Con questo sconto, il listino supera il limite del simulatore di 100.000 €.</p>}
    </div>}
    {(netQuote?.status === "ok" || targetQuote?.status === "ok") && <p className="mt-3 text-xs text-white/60">Calcolo sui parametri standard dell’alloggio. Non include rettifiche contrattuali, imposte, promozioni non già incluse nel prezzo o accrediti bancari.</p>}
  </section>;
}
