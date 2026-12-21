import { CatchUpView } from "@/components/reader-pages";
import { getCatalog } from "@/lib/catalog";

export const metadata = { title: "Catch Me Up" };

export default async function CatchUp() {
  return <CatchUpView catalog={await getCatalog()} />;
}
