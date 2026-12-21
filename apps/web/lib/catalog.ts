import { cache } from "react";
import { catalogSchema, storySchema } from "@nxt/schemas";
import rawCatalog from "../../../packages/schemas/demo/catalog.json";
import { webEnv } from "./env";

export const demoCatalog = catalogSchema.parse(rawCatalog);

export async function apiFetch(path: string, init?: RequestInit) {
  const url = webEnv().NXT_API_URL.replace(/\/$/, "");
  return fetch(url + path, { cache: "no-store", signal: AbortSignal.timeout(8000), ...init });
}

export const getCatalog = cache(async () => {
  if (webEnv().NXT_WEB_SOURCE === "demo") return demoCatalog;
  const response = await apiFetch("/v1/catalog", { signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error("The edition could not be loaded");
  return catalogSchema.parse(await response.json());
});

export const getStory = cache(async (slug: string) => {
  if (webEnv().NXT_WEB_SOURCE === "demo")
    return demoCatalog.stories.find((story) => story.slug === slug) ?? null;
  const response = await apiFetch(`/v1/stories/${encodeURIComponent(slug)}`);
  if (response.status === 404) return null;
  if (!response.ok) throw new Error("The story could not be loaded");
  return storySchema.parse(await response.json());
});
