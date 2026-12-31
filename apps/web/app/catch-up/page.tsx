import { CatchUpView } from "@/components/reader-pages";
import { getCatalog } from "@/lib/catalog";
import { getRadar } from "@/lib/radar-data";

export const metadata = { title: "Catch Me Up" };

export default async function CatchUp() {
  const [catalog, radar] = await Promise.all([getCatalog(), getRadar()]);
  return <CatchUpView catalog={catalog} radar={radar} />;
}
