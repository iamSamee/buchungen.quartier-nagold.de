/**
 * Roles and page permissions (browser + server).
 *
 * - admin: everything, including deleting and managing users.
 * - editor: only the pages ticked for them; never deletes, never manages users.
 *   "Mein Konto" (own password) is always available.
 */
export type Role = "admin" | "editor";
export const ROLE_LABEL: Record<Role, string> = { admin: "Administrator", editor: "Mitarbeiter" };

export const PAGES = [
  { key: "uebersicht", label: "Übersicht", href: "/" },
  { key: "kalender", label: "Kalender", href: "/kalender" },
  { key: "anfragen", label: "Anfragen", href: "/anfragen" },
  { key: "buchungen", label: "Buchungen", href: "/buchungen" },
  { key: "rechnungen", label: "Rechnungen", href: "/rechnungen" },
  { key: "werbung", label: "Werbemails", href: "/werbung" },
  { key: "verfuegbarkeit", label: "Freie Quartiere", href: "/verfuegbarkeit" },
  { key: "preise", label: "Preise & Extras", href: "/preise" },
  { key: "einstellungen", label: "Einstellungen", href: "/einstellungen" },
] as const;
export type PageKey = (typeof PAGES)[number]["key"];
export const PAGE_KEYS = PAGES.map((p) => p.key) as PageKey[];

/** Suggested pages for a new staff member: day-to-day work with requests and bookings. */
export const DEFAULT_EDITOR_PAGES: PageKey[] = ["uebersicht", "kalender", "anfragen", "buchungen", "verfuegbarkeit"];

export type Access = { role: Role; pages: PageKey[] };

export const isAdmin = (a: Access) => a.role === "admin";
export const canSee = (a: Access, page: PageKey) => a.role === "admin" || a.pages.includes(page);
/** Requests and bookings share the booking pages (/buchungen/…): either permission opens them. */
export const canWorkOnBookings = (a: Access) => canSee(a, "anfragen") || canSee(a, "buchungen");

export function parsePages(raw: string): PageKey[] {
  return raw.split(",").map((s) => s.trim()).filter((s): s is PageKey => (PAGE_KEYS as string[]).includes(s));
}
