import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { RadarProfileView } from "@/components/radar-profile";
import { latestSnapshot } from "@/lib/radar";
import { getRadarProfile } from "@/lib/radar-data";

type Route = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Route): Promise<Metadata> {
  const profile = await getRadarProfile((await params).id);
  return { title: profile ? latestSnapshot(profile.entry).identity.value.name : "Radar release" };
}

export default async function RadarProfile({ params }: Route) {
  const profile = await getRadarProfile((await params).id);
  if (!profile) notFound();
  const predecessor = latestSnapshot(profile.entry).predecessor;
  const related = predecessor ? await getRadarProfile(predecessor.value.id) : null;
  const previous =
    related?.entry.kind === "model"
      ? {
          id: related.entry.id,
          name: latestSnapshot(related.entry).identity.value.name,
        }
      : null;
  return <RadarProfileView {...profile} predecessor={previous} />;
}
