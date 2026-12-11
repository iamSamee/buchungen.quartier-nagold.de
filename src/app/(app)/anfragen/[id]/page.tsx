import { BookingDetail, type DetailSearch } from "@/app/(app)/buchungen/[id]/BookingDetail";

export const metadata = { title: "Anfrage" };

export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<DetailSearch> }) {
  return <BookingDetail id={Number((await params).id)} section="anfragen" sp={await searchParams} />;
}
