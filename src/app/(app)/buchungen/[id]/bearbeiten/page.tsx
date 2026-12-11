import { redirect } from "next/navigation";

/** Editing now happens directly on the booking page; old links land there. */
export default async function EditBookingPage({ params }: { params: Promise<{ id: string }> }) {
  redirect(`/buchungen/${Number((await params).id)}`);
}
