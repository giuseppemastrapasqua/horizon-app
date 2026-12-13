"use client";

import { useState, type FormEvent } from "react";
import { parseStayQuoteAmount, simulateStay, type StayQuoteInput } from "@/lib/revenue/control/simulate-stay";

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
  const [netQuote, setNetQuote] = useState<ReturnType<typeof simulateStay> | null>(null);
  const fields = [1, 2, 3];
  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const selected = channels.find(({channel}) => channel === param(data, "quoteChannel"));
    setNetQuote(simulateStay({
      gross: parseStayQuoteAmount(param(data, "quoteGross")) ?? NaN,
      nights: wholeNumber(param(data, "quoteNights")),
      guests: wholeNumber(param(data, "quoteGuests")),
      maxGuests,
      cleaning,
      managementPercent,
      managementVatPercent,
      managementVatMode,
      otaPercent: selected?.percent ?? null,
      comparableBasisConfirmed: param(data, "quoteComparable") === "yes",
      quotes: fields.map(index => ({
        listing: param(data, "listing" + index),
        gross: parseStayQuoteAmount(param(data, "comp" + index)) ?? NaN,
      })),
    }));
  }

  return <section className="mb-5 rounded-2xl border border-white/10 bg-white/[0.035] p-5">
    <h2 className="text-xl text-[#D8B367]">Simulatore del soggiorno</h2>
    <p className="mt-2 text-sm text-white/65">Inserisci il totale che vede l’ospite per tutto il soggiorno, comprese le pulizie se addebitate. Il calcolo avviene nel browser ed è una stima prima delle imposte. Non salva né pubblica tariffe.</p>
    <form method="post" onSubmit={onSubmit} onChange={() => setNetQuote(null)} className="mt-4 space-y-4">
      <div className="grid gap-3 md:grid-cols-4">
        <label className={label}>Totale soggiorno €<input className={field} name="quoteGross" inputMode="decimal" placeholder="es. 1.200,50" required/></label>
        <label className={label}>Notti<input className={field} name="quoteNights" type="number" min={1} max={90} defaultValue={2} required/></label>
        <label className={label}>Ospiti<input className={field} name="quoteGuests" type="number" min={1} max={maxGuests} defaultValue={Math.min(2, maxGuests)} required/></label>
        <label className={label}>Canale<select className={field} name="quoteChannel" defaultValue={channels[0]?.channel ?? ""}>
          {channels.length === 0 && <option value="">Commissione non configurata</option>}
          {channels.map(({channel, percent}) => <option key={channel} value={channel}>{channel} ({percent}%)</option>)}
        </select></label>
      </div>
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
    {netQuote?.status === "invalid" && <p role="status" className="mt-4 text-amber-200">Controlla importo, durata e numero di ospiti.</p>}
    {netQuote?.status === "ok" && <div role="status" className="mt-4 space-y-2 text-sm">
      {netQuote.net ? <>
        <p>Netto stimato proprietario prima delle imposte <strong className="text-[#D8B367]">{euro(netQuote.net.owner)}</strong> · {euro(netQuote.net.perNight)} a notte</p>
        <p>OTA {euro(netQuote.net.ota)} · Pulizie {euro(netQuote.net.cleaning)} una sola volta · Gestione {euro(netQuote.net.management)}</p>
      </> : <p className="text-amber-200">Netto non calcolabile. Manca almeno un costo o una commissione valida nelle impostazioni.</p>}
      {netQuote.market ? <p>Mediana di {netQuote.market.count} offerte confrontabili {euro(netQuote.market.median)} · scarto del tuo lordo {euro(netQuote.market.difference)}</p>
        : <p>Mercato non confrontato. Servono tre offerte distinte a condizioni verificate.</p>}
      <p className="text-xs text-white/60">Calcolo sui parametri standard dell’alloggio. Non include rettifiche contrattuali, imposte, sconti non già inclusi nel prezzo o accrediti bancari.</p>
    </div>}
  </section>;
}
