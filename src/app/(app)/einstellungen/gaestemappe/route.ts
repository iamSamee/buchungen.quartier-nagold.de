/** The stored guest folder PDF, to check it in the browser. */
import { currentUser } from "@/lib/auth";
import { canSee } from "@/lib/permissions";
import { GUEST_FOLDER_FILENAME, readGuestFolder } from "@/lib/guestFolder";

const PAGE = "einstellungen" as const;

export async function GET() {
  const user = await currentUser();
  if (!user) return new Response("Nicht angemeldet", { status: 401 });
  if (!canSee(user, PAGE)) return new Response("Kein Zugriff", { status: 403 });
  const pdf = readGuestFolder();
  if (!pdf) return new Response("Keine Gästemappe hinterlegt", { status: 404 });
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${GUEST_FOLDER_FILENAME}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
