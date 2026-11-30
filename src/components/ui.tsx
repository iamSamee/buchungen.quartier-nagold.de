/** Small presentational helpers (server-safe). */
import Link from "next/link";
import type { ReactNode } from "react";
import { PAYMENT_LABEL, STATUS_LABEL, type BookingStatus, type PaymentStatus } from "@/lib/types";

export const StatusBadge = ({ status }: { status: BookingStatus }) => <span className={`badge badge-${status}`}>{STATUS_LABEL[status]}</span>;
export const PaymentBadge = ({ status }: { status: PaymentStatus }) => <span className={`badge badge-${status}`}>{PAYMENT_LABEL[status]}</span>;

export function PageHead({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="page-head">
      <div>
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {actions && <div className="actions">{actions}</div>}
    </div>
  );
}

export const ApartmentDot = ({ color }: { color: string }) => <span className="dot" style={{ background: color }} />;

export function Tabs({ items, active }: { items: { key: string; label: string; href: string; count?: number }[]; active: string }) {
  return (
    <div className="tabs" role="tablist">
      {items.map((t) => (
        <Link key={t.key} href={t.href} className={t.key === active ? "active" : undefined} role="tab" aria-selected={t.key === active}>
          {t.label}
          {t.count != null && <span className="count">{t.count}</span>}
        </Link>
      ))}
    </div>
  );
}
