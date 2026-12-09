/**
 * Sending email (server only). Uses the same SMTP settings as the website
 * (SMTP_HOST, SMTP_PORT, SMTP_ENCRYPTION, SMTP_USER, SMTP_PASSWORD,
 * SMTP_FROM_EMAIL, SMTP_FROM_NAME).
 */
import "server-only";
import path from "node:path";
import nodemailer, { type Transporter } from "nodemailer";

export const mailConfigured = () => !!(process.env.SMTP_HOST && (process.env.SMTP_FROM_EMAIL || process.env.SMTP_USER));

/** Public address of this app, for links in emails. Never taken from the request (Host header). */
export const appUrl = () => (process.env.APP_URL || "https://buchungen.quartier-nagold.de").replace(/\/+$/, "");

export type Attachment = { filename: string; content: Buffer; contentType?: string };
export type MailMessage = {
  to: string;
  subject: string;
  text: string;
  html: string;
  bcc?: string;
  replyTo?: string;
  attachments?: Attachment[];
  headers?: Record<string, string>;
  /** Shows the logo at the top of the HTML (embedded, so it also shows when remote images are blocked). */
  logo?: boolean;
};

/** The small logo, served from public/. Embedded as cid:logo@quartier-nagold. */
const LOGO_PATH = () => path.join(/* turbopackIgnore: true */ process.cwd(), "public", "logo-klein.png");
export const LOGO_CID = "logo@quartier-nagold";

export const fromAddress = () => (process.env.SMTP_FROM_EMAIL || process.env.SMTP_USER || "") as string;

let transport: Transporter | null = null;

export async function sendMail(msg: MailMessage): Promise<void> {
  if (!mailConfigured()) throw new Error("SMTP ist nicht eingerichtet (SMTP_HOST fehlt).");
  // ssl = implicit TLS (465), tls = STARTTLS (587), none = plain (local test mail catchers only).
  const encryption = process.env.SMTP_ENCRYPTION || "ssl";
  transport ??= nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 465),
    secure: encryption === "ssl",
    requireTLS: encryption === "tls",
    ignoreTLS: encryption === "none",
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD } : undefined,
    connectionTimeout: 12_000,
    greetingTimeout: 12_000,
    socketTimeout: 20_000,
  });
  const { logo, attachments = [], ...rest } = msg;
  await transport.sendMail({
    from: { name: process.env.SMTP_FROM_NAME || "Quartier Nagold", address: fromAddress() },
    ...rest,
    attachments: [
      ...attachments,
      ...(logo ? [{ filename: "logo.png", path: LOGO_PATH(), cid: LOGO_CID, contentDisposition: "inline" as const }] : []),
    ],
  });
}

/**
 * Branded HTML frame for emails to guests: logo top left, optional heading, the
 * text as paragraphs, an optional call-to-action button, an optional Google
 * review button and an optional footer (e.g. unsubscribe link).
 * `body` is plain text and gets escaped. A paragraph that is exactly a key of
 * `boxes` (e.g. "[Zugangscodes]") is replaced by a highlighted box.
 */
export type MailBoxRow = { label: string; value: string; strong?: boolean };
/** A highlighted box: either a text (e.g. access codes, monospace) or label/value rows (e.g. an offer). */
export type MailBox = { title: string; text?: string; rows?: MailBoxRow[]; note?: string };
export type MailCta = { label: string; url: string };
/** Buttons side by side (e.g. accept / decline). `outline` is the quieter second choice. */
export type MailButton = MailCta & { variant?: "primary" | "success" | "outline" };
export type GuestMailOptions = {
  heading?: string;
  cta?: MailCta | null;
  buttons?: MailButton[];
  reviewUrl?: string;
  footerHtml?: string;
  boxes?: Record<string, MailBox>;
};
export function guestMailHtml(body: string, opts: GuestMailOptions = {}) {
  const { heading = "", cta = null, reviewUrl = "", footerHtml = "", boxes = {} } = opts;
  const buttons: MailButton[] = opts.buttons?.length ? opts.buttons : cta ? [cta] : [];
  const paragraphs = body
    .replace(/\r\n?/g, "\n")
    .trim()
    .split(/\n{2,}/)
    .map((p) => {
      const box = boxes[p.trim()];
      if (box) return boxHtml(box);
      return `<p style="margin:0 0 14px">${esc(p).replace(/\n/g, "<br>")}</p>`;
    })
    .join("");
  return `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;background:#f5f6f8;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#101828">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border:1px solid #e4e7ec;border-radius:12px">
<tr><td align="left" style="padding:28px 32px 8px"><img src="cid:${LOGO_CID}" width="110" alt="Quartier Nagold" style="display:block;width:110px;height:auto;border:0"></td></tr>
${heading ? `<tr><td style="padding:16px 32px 0"><h1 style="margin:0;font-size:21px;line-height:1.3;font-weight:700;color:#0d2340">${esc(heading)}</h1></td></tr>` : ""}
<tr><td style="padding:16px 32px ${buttons.length ? "4px" : "20px"};font-size:15px;line-height:1.6">${paragraphs}</td></tr>
${buttons.length ? `<tr><td align="left" style="padding:8px 32px 28px">${buttons.map(buttonHtml).join("")}</td></tr>` : ""}
${reviewUrl ? reviewBlock(reviewUrl) : ""}
${footerHtml ? `<tr><td style="padding:16px 32px 24px;border-top:1px solid #e4e7ec;font-size:12px;line-height:1.5;color:#667085">${footerHtml}</td></tr>` : ""}
</table></td></tr></table></body></html>`;
}

const BUTTON_STYLE: Record<NonNullable<MailButton["variant"]>, string> = {
  primary: "background:#0d2340;color:#fff;border:2px solid #0d2340",
  success: "background:#067647;color:#fff;border:2px solid #067647",
  outline: "background:#fff;color:#0d2340;border:2px solid #d0d5dd",
};
const buttonHtml = (b: MailButton) =>
  `<a href="${esc(b.url)}" style="display:inline-block;${BUTTON_STYLE[b.variant ?? "primary"]};text-decoration:none;font-weight:600;font-size:15px;padding:12px 22px;border-radius:8px;margin:0 8px 8px 0">${esc(b.label)}</a>`;

function boxHtml(box: MailBox) {
  if (box.rows) {
    const rows = box.rows
      .map((r) => {
        const w = r.strong ? "font-weight:700;color:#0d2340;font-size:16px;border-top:1px solid #e6dcc8;padding-top:10px" : "color:#344054";
        return `<tr><td style="padding:4px 12px 4px 0;font-size:14px;${w}">${esc(r.label)}</td><td align="right" style="padding:4px 0;font-size:14px;white-space:nowrap;${w}">${esc(r.value)}</td></tr>`;
      })
      .join("");
    return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 18px;background:#f4f1ea;border:1px solid #e6dcc8;border-radius:10px"><tr><td style="padding:16px 20px">
<p style="margin:0 0 10px;font-size:12px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#8a6d3b">${esc(box.title)}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows}</table>
${box.note ? `<p style="margin:10px 0 0;font-size:12px;color:#667085">${esc(box.note)}</p>` : ""}
</td></tr></table>`;
  }
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 18px;background:#f4f1ea;border:1px solid #e6dcc8;border-radius:10px"><tr><td style="padding:16px 20px">
<p style="margin:0 0 8px;font-size:12px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#8a6d3b">${esc(box.title)}</p>
<p style="margin:0;font-size:17px;line-height:1.6;font-weight:600;color:#0d2340;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace">${esc(box.text ?? "").replace(/\n/g, "<br>")}</p>
</td></tr></table>`;
}

function reviewBlock(url: string) {
  return `<tr><td align="center" style="padding:4px 32px 28px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f9fafb;border:1px solid #e4e7ec;border-radius:10px"><tr><td align="center" style="padding:18px 20px">
<p style="margin:0 0 4px;font-size:20px;letter-spacing:2px;color:#f5b400">&#9733;&#9733;&#9733;&#9733;&#9733;</p>
<p style="margin:0 0 14px;font-size:14px;line-height:1.5;color:#344054">Hat es Ihnen bei uns gefallen? Über eine Bewertung auf Google freuen wir uns sehr.</p>
<a href="${esc(url)}" style="display:inline-block;background:#0d2340;color:#fff;text-decoration:none;font-weight:600;font-size:14px;padding:11px 20px;border-radius:8px">Jetzt auf Google bewerten</a>
</td></tr></table></td></tr>`;
}

/** Same request for the plain-text part of an email. */
export const reviewText = (url: string) => (url ? `\n\nHat es Ihnen bei uns gefallen? Über eine Bewertung auf Google freuen wir uns sehr:\n${url}` : "");

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);

export function resetEmail(name: string, link: string) {
  const hello = name ? `Hallo ${name},` : "Hallo,";
  const text = `${hello}

für Ihr Konto in der Buchungsverwaltung von Quartier Nagold wurde ein neues Passwort angefordert.

Neues Passwort festlegen (Link 60 Minuten gültig):
${link}

Falls Sie das nicht waren, ignorieren Sie diese E-Mail einfach. Ihr Passwort bleibt dann unverändert.

Quartier Nagold · Buchungsverwaltung`;
  const html = `<!doctype html><html lang="de"><body style="margin:0;background:#f5f6f8;font-family:-apple-system,Segoe UI,Roboto,sans-serif;color:#101828">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#fff;border:1px solid #e4e7ec;border-radius:12px">
<tr><td style="padding:28px 28px 8px;font-size:12px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#667085">Quartier Nagold · Buchungsverwaltung</td></tr>
<tr><td style="padding:0 28px;font-size:15px;line-height:1.55">
<p>${esc(hello)}</p>
<p>für Ihr Konto wurde ein neues Passwort angefordert.</p>
<p style="margin:24px 0"><a href="${esc(link)}" style="display:inline-block;background:#1d4ed8;color:#fff;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:8px">Neues Passwort festlegen</a></p>
<p style="color:#667085;font-size:13px">Der Link ist 60 Minuten gültig und funktioniert nur einmal. Falls Sie das nicht waren, ignorieren Sie diese E-Mail einfach – Ihr Passwort bleibt unverändert.</p>
</td></tr>
<tr><td style="padding:16px 28px 28px;font-size:12px;color:#98a2b3;word-break:break-all">Link funktioniert nicht? Kopieren Sie diese Adresse in den Browser:<br>${esc(link)}</td></tr>
</table></td></tr></table></body></html>`;
  return { subject: "Neues Passwort für die Buchungsverwaltung", text, html };
}

/** Invitation for a new user: link to set their own password (7 days). */
export function inviteEmail(name: string, email: string, link: string) {
  const hello = name ? `Hallo ${name},` : "Hallo,";
  const text = `${hello}

für Sie wurde ein Zugang zur Buchungsverwaltung von Quartier Nagold angelegt (Benutzername: ${email}).

Bitte legen Sie über diesen Link Ihr Passwort fest (7 Tage gültig):
${link}

Danach melden Sie sich unter ${appUrl()} an.

Quartier Nagold · Buchungsverwaltung`;
  return {
    subject: "Ihr Zugang zur Buchungsverwaltung Quartier Nagold",
    text,
    html: guestMailHtml(`${hello}\n\nfür Sie wurde ein Zugang zur Buchungsverwaltung von Quartier Nagold angelegt (Benutzername: ${email}).\n\nBitte legen Sie über den Button Ihr Passwort fest. Der Link ist 7 Tage gültig.`, {
      heading: "Ihr Zugang zur Buchungsverwaltung",
      cta: { label: "Passwort festlegen", url: link },
    }),
  };
}
