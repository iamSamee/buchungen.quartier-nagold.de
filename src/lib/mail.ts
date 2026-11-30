/**
 * Sending email (server only). Uses the same SMTP settings as the website
 * (SMTP_HOST, SMTP_PORT, SMTP_ENCRYPTION, SMTP_USER, SMTP_PASSWORD,
 * SMTP_FROM_EMAIL, SMTP_FROM_NAME).
 */
import "server-only";
import nodemailer from "nodemailer";

export const mailConfigured = () => !!(process.env.SMTP_HOST && (process.env.SMTP_FROM_EMAIL || process.env.SMTP_USER));

/** Public address of this app, for links in emails. Never taken from the request (Host header). */
export const appUrl = () => (process.env.APP_URL || "https://buchungen.quartier-nagold.de").replace(/\/+$/, "");

export async function sendMail(msg: { to: string; subject: string; text: string; html: string }): Promise<void> {
  if (!mailConfigured()) throw new Error("SMTP ist nicht eingerichtet (SMTP_HOST fehlt).");
  // ssl = implicit TLS (465), tls = STARTTLS (587), none = plain (local test mail catchers only).
  const encryption = process.env.SMTP_ENCRYPTION || "ssl";
  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 465),
    secure: encryption === "ssl",
    requireTLS: encryption === "tls",
    ignoreTLS: encryption === "none",
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD } : undefined,
    connectionTimeout: 12_000,
    greetingTimeout: 12_000,
    socketTimeout: 12_000,
  });
  await transporter.sendMail({
    from: { name: process.env.SMTP_FROM_NAME || "Quartier Nagold", address: (process.env.SMTP_FROM_EMAIL || process.env.SMTP_USER) as string },
    ...msg,
  });
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);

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
