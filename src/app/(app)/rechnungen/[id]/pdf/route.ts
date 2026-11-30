/** The invoice as PDF (opens in the browser; ?download=1 saves it). */
import { currentUser } from "@/lib/auth";
import { getInvoice, renderInvoicePdf } from "@/lib/invoices";

export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!(await currentUser())) return new Response("Nicht angemeldet", { status: 401 });
  const inv = getInvoice(Number((await ctx.params).id));
  if (!inv) return new Response("Nicht gefunden", { status: 404 });
  const pdf = await renderInvoicePdf(inv);
  const download = new URL(request.url).searchParams.has("download");
  return new Response(Buffer.from(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="Rechnung-${inv.number}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
