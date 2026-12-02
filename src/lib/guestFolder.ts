/**
 * The guest folder (Gästemappe): one PDF, uploaded in Einstellungen and attached
 * to every booking confirmation. Stored next to the database in $DATA_DIR.
 */
import "server-only";
import { existsSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { dataDir } from "./db";

export const GUEST_FOLDER_MAX_BYTES = 10 * 1024 * 1024;
export const GUEST_FOLDER_FILENAME = "Gaestemappe-Quartier-Nagold.pdf";

const file = () => path.join(dataDir(), "gaestemappe.pdf");

export function guestFolderInfo(): { size: number; updatedAt: string } | null {
  if (!existsSync(file())) return null;
  const st = statSync(file());
  return { size: st.size, updatedAt: st.mtime.toISOString() };
}

export const readGuestFolder = (): Buffer | null => (existsSync(file()) ? readFileSync(file()) : null);

/** Only real PDFs (checked by their first bytes, not the file name). */
export function saveGuestFolder(bytes: Buffer): string | null {
  if (bytes.length === 0) return "Die Datei ist leer.";
  if (bytes.length > GUEST_FOLDER_MAX_BYTES) return "Die Datei ist zu groß (höchstens 10 MB).";
  if (bytes.subarray(0, 5).toString("latin1") !== "%PDF-") return "Bitte eine PDF-Datei hochladen.";
  const tmp = `${file()}.tmp`;
  writeFileSync(tmp, bytes);
  renameSync(tmp, file());
  return null;
}

export function deleteGuestFolder() {
  if (existsSync(file())) unlinkSync(file());
}
