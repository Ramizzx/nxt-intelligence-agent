import { RadarView } from "@/components/discover";
import { getCatalog } from "@/lib/catalog";

export const metadata = { title: "AI Radar" };

export default async function Radar() {
  return <RadarView catalog={await getCatalog()} />;
}
