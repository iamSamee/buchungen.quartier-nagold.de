"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon } from "./Icons";

const items = [
  { href: "/", label: "Übersicht", short: "Übersicht", icon: "home", mobile: true },
  { href: "/kalender", label: "Kalender", short: "Kalender", icon: "calendar", mobile: true },
  { href: "/anfragen", label: "Anfragen", short: "Anfragen", icon: "inbox", mobile: true },
  { href: "/buchungen", label: "Buchungen", short: "Buchungen", icon: "list", mobile: true },
  { href: "/rechnungen", label: "Rechnungen", short: "Rechnungen", icon: "file", mobile: false },
  { href: "/werbung", label: "Werbemails", short: "Werbung", icon: "send", mobile: false },
  { href: "/verfuegbarkeit", label: "Verfügbarkeit", short: "Sperren", icon: "lock", mobile: false },
  { href: "/preise", label: "Preise & Extras", short: "Preise", icon: "tag", mobile: false },
  { href: "/einstellungen", label: "Einstellungen", short: "Mehr", icon: "settings", mobile: true },
];

export function Nav({ requests, variant }: { requests: number; variant: "sidebar" | "mobile" }) {
  const path = usePathname();
  const active = (href: string) => (href === "/" ? path === "/" : path.startsWith(href));
  const list = variant === "mobile" ? items.filter((i) => i.mobile) : items;
  return (
    <nav className={variant === "mobile" ? "mobile-nav" : "nav"} aria-label="Hauptnavigation">
      {list.map((i) => (
        <Link key={i.href} href={i.href} className={active(i.href) ? "active" : undefined} aria-current={active(i.href) ? "page" : undefined}>
          <Icon name={i.icon} />
          <span>{variant === "mobile" ? i.short : i.label}</span>
          {i.href === "/anfragen" && requests > 0 && <span className="badge">{requests}</span>}
        </Link>
      ))}
    </nav>
  );
}
