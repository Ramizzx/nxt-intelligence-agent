import { TodayView } from "@/components/today";
import { getCatalog } from "@/lib/catalog";

export default async function Home() {
  return <TodayView catalog={await getCatalog()} />;
}
