import { BookingDetail, type DetailSearch } from "./BookingDetail";

export const metadata = { title: "Buchung" };

export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<DetailSearch> }) {
  return <BookingDetail id={Number((await params).id)} section="buchungen" sp={await searchParams} />;
}
