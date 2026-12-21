import { notFound } from "next/navigation";
import { slugSchema } from "@nxt/schemas";
import { ArticleView } from "@/components/article";
import { getCatalog, getStory } from "@/lib/catalog";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props) {
  const { slug } = await params;
  if (!slugSchema.safeParse(slug).success) return { title: "Story unavailable" };
  const story = await getStory(slug);
  return story ? { title: story.title, description: story.dek } : { title: "Story unavailable" };
}

export default async function StoryPage({ params }: Props) {
  const { slug } = await params;
  if (!slugSchema.safeParse(slug).success) notFound();
  const [story, catalog] = await Promise.all([getStory(slug), getCatalog()]);
  if (!story) notFound();
  const related = catalog.stories
    .filter((item) => item.slug !== slug)
    .map((item) => ({
      item,
      score:
        Number(item.category === story.category) +
        item.tags.filter((tag) => story.tags.includes(tag)).length * 2,
    }))
    .filter(({ score }) => score > 0)
    .sort((left, right) => right.score - left.score)
    .slice(0, 3)
    .map(({ item }) => item);
  return <ArticleView story={story} date={catalog.date} mode={catalog.mode} related={related} />;
}
