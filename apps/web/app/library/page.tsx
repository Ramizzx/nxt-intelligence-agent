import { LibraryView } from "@/components/reader-pages";
import { getCatalog } from "@/lib/catalog";

export const metadata = { title: "Library" };

export default async function Library() {
  return <LibraryView catalog={await getCatalog()} />;
}
