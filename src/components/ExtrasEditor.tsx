"use client";
/** Extras of one booking: add from the catalog or a custom one, change price / quantity, remove. */
import { useState } from "react";
import { centsToInput, extraMultiplier, formatMoney, parseMoney } from "@/lib/pricing";
import { EXTRA_UNIT_LABEL, type BookingExtra, type Extra, type ExtraUnit } from "@/lib/types";

export function ExtrasEditor({ extras, setExtras, catalog, nights, guests }: {
  extras: BookingExtra[]; setExtras: (f: (list: BookingExtra[]) => BookingExtra[]) => void; catalog: Extra[]; nights: number; guests: number;
}) {
  const [custom, setCustom] = useState({ name: "", price: "", unit: "once" as ExtraUnit });
  const addCatalogExtra = (e: Extra) =>
    setExtras((list) => {
      const existing = list.findIndex((x) => x.extraId === e.id);
      if (existing >= 0) return list.map((x, i) => (i === existing ? { ...x, quantity: x.quantity + 1 } : x));
      return [...list, { extraId: e.id, name: e.name, unit: e.unit, priceCents: e.priceCents, quantity: 1 }];
    });
  const updateExtra = (i: number, patch: Partial<BookingExtra>) => setExtras((list) => list.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const b = { guests };
  return (
    <>
      {catalog.length > 0 && (
        <div className="row">
          {catalog.map((e) => (
            <button key={e.id} type="button" className="btn btn-sm" onClick={() => addCatalogExtra(e)} title={e.description || undefined}>
              + {e.name} <span className="muted">{formatMoney(e.priceCents)} {EXTRA_UNIT_LABEL[e.unit]}</span>
            </button>
          ))}
        </div>
      )}
      {extras.length > 0 && (
        <div className="table-wrap">
          <table className="table extras-table">
            <thead>
              <tr><th>Leistung</th><th>Preis</th><th>Menge</th><th className="right">Summe</th><th /></tr>
            </thead>
            <tbody>
              {extras.map((e, i) => {
                const lineCents = e.priceCents * e.quantity * extraMultiplier(e.unit, Math.max(0, nights), Math.max(1, b.guests));
                return (
                  <tr key={`${i}-${e.name}-${e.priceCents}`}>
                    <td>{e.name}<div className="muted small">{EXTRA_UNIT_LABEL[e.unit]}</div></td>
                    <td style={{ width: 120 }}>
                      <input className="input input-sm" defaultValue={centsToInput(e.priceCents)} inputMode="decimal" aria-label="Preis"
                        onBlur={(ev) => { const c = parseMoney(ev.target.value); if (c != null) updateExtra(i, { priceCents: c }); }} />
                    </td>
                    <td style={{ width: 90 }}>
                      <input className="input input-sm" type="number" min={1} value={e.quantity} aria-label="Menge"
                        onChange={(ev) => updateExtra(i, { quantity: Math.max(1, Number(ev.target.value) || 1) })} />
                    </td>
                    <td className="right num nowrap">{formatMoney(lineCents)}</td>
                    <td className="right"><button type="button" className="btn-link danger" onClick={() => setExtras((l) => l.filter((_, j) => j !== i))}>Entfernen</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <div className="row">
        <input className="input input-sm" placeholder="Eigene Leistung" value={custom.name} onChange={(e) => setCustom({ ...custom, name: e.target.value })} style={{ flex: "2 1 180px", width: "auto" }} aria-label="Name der Leistung" />
        <input className="input input-sm" placeholder="Preis €" inputMode="decimal" value={custom.price} onChange={(e) => setCustom({ ...custom, price: e.target.value })} style={{ flex: "1 1 90px", width: "auto" }} aria-label="Preis" />
        <select className="select input-sm" value={custom.unit} onChange={(e) => setCustom({ ...custom, unit: e.target.value as ExtraUnit })} style={{ flex: "1 1 140px", width: "auto" }} aria-label="Einheit">
          {(Object.keys(EXTRA_UNIT_LABEL) as ExtraUnit[]).map((u) => <option key={u} value={u}>{EXTRA_UNIT_LABEL[u]}</option>)}
        </select>
        <button type="button" className="btn btn-sm" disabled={!custom.name.trim() || parseMoney(custom.price) == null}
          onClick={() => { setExtras((l) => [...l, { extraId: null, name: custom.name.trim(), unit: custom.unit, priceCents: parseMoney(custom.price) ?? 0, quantity: 1 }]); setCustom({ name: "", price: "", unit: "once" }); }}>
          Hinzufügen
        </button>
      </div>
    </>
  );
}
