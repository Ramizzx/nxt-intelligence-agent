import { slugSchema } from "@nxt/schemas";
import { AskView } from "@/components/ask";
import { getCatalog, getStory } from "@/lib/catalog";

export const metadata = { title: "Ask NXT" };

export default async function Ask({ searchParams }: { searchParams: Promise<{ story?: string }> }) {
  const context = slugSchema.safeParse((await searchParams).story);
  const [catalog, story] = await Promise.all([
    getCatalog(),
    context.success ? getStory(context.data) : null,
  ]);
  return <AskView key={story?.slug} catalog={catalog} story={story} />;
}
