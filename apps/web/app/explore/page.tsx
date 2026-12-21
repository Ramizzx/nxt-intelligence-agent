import { ExploreView } from "@/components/discover";
import { getCatalog } from "@/lib/catalog";

export const metadata = { title: "Explore" };

export default async function Explore({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[] }>;
}) {
  const { q } = await searchParams;
  const query = (typeof q === "string" ? q : (q?.[0] ?? "")).slice(0, 120);
  return <ExploreView key={query} catalog={await getCatalog()} initial={query} />;
}
