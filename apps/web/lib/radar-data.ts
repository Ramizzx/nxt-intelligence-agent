import { cache } from "react";
import { radarCatalogSchema, radarKeySchema, radarProfileSchema } from "@nxt/schemas";
import rawRadar from "../../../packages/schemas/demo/radar.json";
import { apiFetch } from "./catalog";
import { webEnv } from "./env";

const demo = radarCatalogSchema.parse(rawRadar);

export const getRadar = cache(async () => {
  if (webEnv().NXT_WEB_SOURCE === "demo") return demo;
  const response = await apiFetch("/v1/radar");
  if (!response.ok) throw new Error("The Radar could not be loaded");
  return radarCatalogSchema.parse(await response.json());
});

export const getRadarProfile = cache(async (id: string) => {
  if (!radarKeySchema.safeParse(id).success) return null;
  if (webEnv().NXT_WEB_SOURCE === "demo") {
    const entry = demo.entries.find((item) => item.id === id);
    return entry ? { mode: demo.mode, entry } : null;
  }
  const response = await apiFetch(`/v1/radar/${encodeURIComponent(id)}`);
  if (response.status === 404) return null;
  if (!response.ok) throw new Error("The Radar profile could not be loaded");
  return radarProfileSchema.parse(await response.json());
});
