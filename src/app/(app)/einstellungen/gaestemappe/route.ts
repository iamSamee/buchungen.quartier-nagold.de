/** The stored guest folder PDF, to check it in the browser. */
import { currentUser } from "@/lib/auth";
import { GUEST_FOLDER_FILENAME, readGuestFolder } from "@/lib/guestFolder";

export async function GET() {
  if (!(await currentUser())) return new Response("Nicht angemeldet", { status: 401 });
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
