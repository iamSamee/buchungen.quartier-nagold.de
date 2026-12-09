"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon } from "./Icons";
import { canSee, type Access, type PageKey } from "@/lib/permissions";

const items: { page: PageKey; href: string; label: string; short: string; icon: string; mobile: boolean }[] = [
  { page: "uebersicht", href: "/", label: "Übersicht", short: "Übersicht", icon: "home", mobile: true },
  { page: "kalender", href: "/kalender", label: "Kalender", short: "Kalender", icon: "calendar", mobile: true },
  { page: "anfragen", href: "/anfragen", label: "Anfragen", short: "Anfragen", icon: "inbox", mobile: true },
  { page: "buchungen", href: "/buchungen", label: "Buchungen", short: "Buchungen", icon: "list", mobile: true },
  { page: "rechnungen", href: "/rechnungen", label: "Rechnungen", short: "Rechnungen", icon: "file", mobile: false },
  { page: "werbung", href: "/werbung", label: "Werbemails", short: "Werbung", icon: "send", mobile: false },
  { page: "verfuegbarkeit", href: "/verfuegbarkeit", label: "Freie Quartiere", short: "Frei", icon: "lock", mobile: false },
  { page: "preise", href: "/preise", label: "Preise & Extras", short: "Preise", icon: "tag", mobile: false },
  { page: "einstellungen", href: "/einstellungen", label: "Einstellungen", short: "Mehr", icon: "settings", mobile: true },
];

export function Nav({ requests, variant, access }: { requests: number; variant: "sidebar" | "mobile"; access: Access }) {
  const path = usePathname();
  const active = (href: string) => (href === "/" ? path === "/" : path.startsWith(href));
  // Einstellungen always stays: it holds "Mein Konto" (own password) for everybody.
  const allowed = items
    .filter((i) => i.page === "einstellungen" || canSee(access, i.page))
    .map((i) => (i.page === "einstellungen" && !canSee(access, "einstellungen") ? { ...i, label: "Mein Konto", short: "Konto" } : i));
  const list = variant === "mobile" ? allowed.filter((i) => i.mobile) : allowed;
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
