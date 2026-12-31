import { WeeklyReport } from "@/components/weekly";
import { getCatalog } from "@/lib/catalog";

export const metadata = { title: "Weekly intelligence report" };

export default async function Weekly() {
  return <WeeklyReport catalog={await getCatalog()} />;
}
