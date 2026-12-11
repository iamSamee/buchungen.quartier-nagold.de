import Link from "next/link";
import type { CSSProperties } from "react";
import { requirePage } from "@/lib/auth";
import { addMonths, firstOfMonth, formatDate, formatMonth, isMonth, monthDays, monthOf, nightsBetween, nightsLabel, todayIso, WEEKDAYS_SHORT, weekday } from "@/lib/dates";
import { guestName, listApartments, listBlocks, listBookingsInRange, type BookingRow } from "@/lib/repo";
import { STATUS_LABEL, bookingPath } from "@/lib/types";
import { ApartmentDot, PageHead, StatusBadge } from "@/components/ui";
import { Icon } from "@/components/Icons";

export const metadata = { title: "Kalender" };

type Item = { key: string; start: string; end: string; href: string; className: string; color?: string; title: string; sub: string; tip: string };

/** Greedy lane assignment so overlapping items stack instead of covering each other. */
function lanes(items: Item[]): (Item & { lane: number })[] {
  const ends: string[] = [];
  return [...items]
    .sort((a, b) => a.start.localeCompare(b.start))
    .map((it) => {
      let lane = ends.findIndex((e) => e <= it.start);
      if (lane === -1) lane = ends.length;
      ends[lane] = it.end;
      return { ...it, lane };
    });
}

function Row({ label, items, days, monthStart, monthEnd, today, newHref, className }: {
  label: React.ReactNode; items: Item[]; days: string[]; monthStart: string; monthEnd: string; today: string; newHref: (day: string) => string; className?: string;
}) {
  const placed = lanes(items);
  const laneCount = Math.max(1, ...placed.map((p) => p.lane + 1));
  const col = (iso: string) => days.indexOf(iso) + 2;
  return (
    <div className={`cal-row ${className ?? ""}`} style={{ gridTemplateRows: `repeat(${laneCount}, auto)` }}>
      <div className="cal-label">{label}</div>
      {days.map((d, i) => (
        <Link
          key={d}
          href={newHref(d)}
          className={`cal-cell${d === today ? " today" : weekday(d) >= 5 ? " weekend" : ""}${d < today ? " past" : ""}`}
          style={{ gridColumn: i + 2 }}
          title={`${formatDate(d)}: neue Buchung anlegen`}
          aria-label={`${formatDate(d)}: neue Buchung anlegen`}
          prefetch={false}
        />
      ))}
      {placed.map((it) => {
        const cutStart = it.start < monthStart;
        const cutEnd = it.end > monthEnd;
        const from = cutStart ? 2 : col(it.start);
        const to = cutEnd ? days.length + 2 : col(it.end);
        const style: CSSProperties = { gridColumn: `${from} / ${to}`, gridRow: it.lane + 1, backgroundColor: it.color };
        return (
          <Link key={it.key} href={it.href} className={`cal-bar ${it.className}${cutStart ? " cut-start" : ""}${cutEnd ? " cut-end" : ""}`} style={style} title={it.tip}>
            <b>{it.title}</b>
            <span>{it.sub}</span>
          </Link>
        );
      })}
    </div>
  );
}

export default async function CalendarPage({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  await requirePage("kalender");
  const today = todayIso();
  const { m } = await searchParams;
  const month = isMonth(m) ? m : monthOf(today);
  const days = monthDays(month);
  const monthStart = firstOfMonth(month);
  const monthEnd = firstOfMonth(addMonths(month, 1));

  const apartments = listApartments(true);
  const bookings = listBookingsInRange(monthStart, monthEnd, ["request", "option", "confirmed"]);
  const blocks = listBlocks(monthStart, monthEnd);

  const bookingItem = (b: BookingRow, color?: string): Item => {
    const nights = nightsBetween(b.arrival, b.departure);
    return {
      key: `b${b.id}`,
      start: b.arrival,
      end: b.departure,
      href: bookingPath(b),
      className: b.status,
      color,
      title: guestName(b),
      sub: `${b.guests} Pers. · ${nightsLabel(nights)}`,
      tip: `${STATUS_LABEL[b.status]}: ${guestName(b)}${b.company && b.firstName ? ` (${b.company})` : ""}\n${formatDate(b.arrival)} – ${formatDate(b.departure)} · ${nightsLabel(nights)} · ${b.guests} Pers.`,
    };
  };

  const requests = bookings.filter((b) => b.status === "request");
  const agenda = bookings.filter((b) => b.status !== "request").sort((a, b) => a.arrival.localeCompare(b.arrival));
  const aptById = new Map(apartments.map((a) => [a.id, a]));

  return (
    <>
      <PageHead
        title="Kalender"
        subtitle="Auf einen freien Tag klicken, um eine Buchung anzulegen."
        actions={
          <>
            <Link href="/verfuegbarkeit" className="btn">Zeitraum sperren</Link>
            <Link href="/buchungen/neu" className="btn btn-primary"><Icon name="plus" size={16} /> Neue Buchung</Link>
          </>
        }
      />

      <div className="cal-toolbar">
        <Link className="btn btn-sm" href={`/kalender?m=${addMonths(month, -1)}`} aria-label="Vorheriger Monat"><Icon name="left" size={16} /></Link>
        <Link className="btn btn-sm" href={`/kalender?m=${addMonths(month, 1)}`} aria-label="Nächster Monat"><Icon name="right" size={16} /></Link>
        <h2>{formatMonth(month)}</h2>
        {month !== monthOf(today) && <Link className="btn btn-sm btn-ghost" href="/kalender">Heute</Link>}
        <div className="cal-legend">
          <span><i className="swatch" style={{ background: "#2563eb" }} /> Bestätigt</span>
          <span><i className="swatch" style={{ background: "repeating-linear-gradient(135deg,#2563eb 0 3px,#6b93f0 3px 6px)" }} /> Reserviert</span>
          <span><i className="swatch" style={{ background: "#fffaeb", border: "1px dashed #f79009" }} /> Anfrage</span>
          <span><i className="swatch" style={{ background: "repeating-linear-gradient(135deg,#d0d5dd 0 3px,#f2f4f7 3px 6px)" }} /> Gesperrt</span>
        </div>
      </div>

      <div className="card cal-scroll">
        <div className="cal" style={{ "--days": days.length } as CSSProperties}>
          <div className="cal-row cal-head">
            <div className="cal-label"><span className="small muted">Quartier</span></div>
            {days.map((d, i) => (
              <div key={d} className={`cal-day${d === today ? " today" : weekday(d) >= 5 ? " weekend" : ""}`} style={{ gridColumn: i + 2 }}>
                <span>{WEEKDAYS_SHORT[weekday(d)]}</span>
                <b>{Number(d.slice(8, 10))}</b>
              </div>
            ))}
          </div>

          {apartments.map((a) => {
            const items = [
              ...bookings.filter((b) => b.apartmentId === a.id && b.status !== "request").map((b) => bookingItem(b, a.color)),
              ...blocks.filter((x) => x.apartmentId === a.id).map<Item>((x) => ({
                key: `x${x.id}`, start: x.start, end: x.end, href: "/verfuegbarkeit", className: "block",
                title: x.reason || "Gesperrt", sub: "Gesperrt", tip: `Gesperrt: ${x.reason || "ohne Grund"}\n${formatDate(x.start)} – ${formatDate(x.end)}`,
              })),
            ];
            const booked = new Set<string>();
            for (const it of items) for (const d of days) if (d >= it.start && d < it.end) booked.add(d);
            const pct = Math.round((booked.size / days.length) * 100);
            return (
              <Row
                key={a.id}
                label={
                  <>
                    <strong><ApartmentDot color={a.color} /> {a.name}</strong>
                    <span>{pct} % belegt</span>
                  </>
                }
                items={items}
                days={days}
                monthStart={monthStart}
                monthEnd={monthEnd}
                today={today}
                newHref={(d) => `/buchungen/neu?apt=${a.id}&from=${d}`}
              />
            );
          })}

          <Row
            className="cal-requests"
            label={
              <>
                <strong>Offene Anfragen</strong>
                <span>{requests.length ? `${requests.length} in diesem Monat` : "keine"}</span>
              </>
            }
            items={requests.map((b) => bookingItem(b))}
            days={days}
            monthStart={monthStart}
            monthEnd={monthEnd}
            today={today}
            newHref={(d) => `/buchungen/neu?from=${d}`}
          />
        </div>
      </div>

      <section className="card" style={{ marginTop: 16 }}>
        <div className="card-head"><h2>Buchungen im {formatMonth(month)}</h2></div>
        {agenda.length === 0 ? (
          <p className="empty">Keine Buchungen in diesem Monat.</p>
        ) : (
          <div className="list">
            {agenda.map((b) => {
              const a = b.apartmentId ? aptById.get(b.apartmentId) : undefined;
              return (
                <Link key={b.id} href={bookingPath(b)} className="list-item">
                  {a && <ApartmentDot color={a.color} />}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 600 }}>{guestName(b)} <span className="muted small">· {a?.name}</span></div>
                    <div className="muted small">{formatDate(b.arrival)} – {formatDate(b.departure)} · {nightsLabel(nightsBetween(b.arrival, b.departure))} · {b.guests} Pers.</div>
                  </div>
                  <StatusBadge status={b.status} />
                </Link>
              );
            })}
          </div>
        )}
      </section>
    </>
  );
}
