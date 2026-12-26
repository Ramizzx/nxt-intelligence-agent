import { RadarCoverage } from "@/components/discover";
import { ModelRadar } from "@/components/model-radar";
import { getCatalog } from "@/lib/catalog";
import { getRadar, getRadarProfile } from "@/lib/radar-data";

export const metadata = { title: "AI Radar" };

export default async function Radar({
  searchParams,
}: {
  searchParams: Promise<{ left?: string | string[]; right?: string | string[] }>;
}) {
  const [query, catalog, coverage] = await Promise.all([searchParams, getRadar(), getCatalog()]);
  const entries = new Map(catalog.entries.map((entry) => [entry.id, entry]));
  const requested = [
    ...new Set(
      [query.left, query.right].filter(
        (value): value is string => typeof value === "string" && !entries.has(value),
      ),
    ),
  ];
  const additional = await Promise.all(requested.map(getRadarProfile));
  for (const profile of additional) {
    if (profile?.entry.kind === "model") entries.set(profile.entry.id, profile.entry);
  }
  function selection(value: string | string[] | undefined) {
    return typeof value === "string" && entries.get(value)?.kind === "model" ? value : "";
  }
  const left = selection(query.left);
  const selectedRight = selection(query.right);
  const right = left === selectedRight ? "" : selectedRight;
  return (
    <>
      <ModelRadar
        catalog={{ ...catalog, entries: [...entries.values()] }}
        initialPair={[left, right]}
      />
      <div className="radar-coverage">
        <RadarCoverage catalog={coverage} />
      </div>
    </>
  );
}
