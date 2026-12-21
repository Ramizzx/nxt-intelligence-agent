"use client";

import { useSyncExternalStore } from "react";
import { categories, readingModes, slugSchema } from "@nxt/schemas";
import { z } from "zod";

export const storeKey = "nxt-reader-v1";
const changed = "nxt-reader-changed";
const prefsSchema = z.object({
  name: z.string().max(30).catch(""),
  interests: z.array(z.enum(categories)).max(6).catch(["AI", "Technology"]),
  mode: z.enum(readingModes).catch("simple"),
  locale: z.enum(["en-US", "en-GB"]).catch("en-US"),
  theme: z.enum(["system", "light", "dark"]).catch("system"),
  duration: z.union([z.literal(1), z.literal(5), z.literal(10)]).catch(5),
  bookmarks: z.array(slugSchema).catch([]),
  followed: z.array(slugSchema).catch([]),
  read: z.record(z.string(), z.array(slugSchema)).catch({}),
});

type Preferences = z.infer<typeof prefsSchema>;
const defaults = prefsSchema.parse({});
let lastRaw: string | null = null;
let lastSnapshot = defaults;

function current() {
  try {
    const raw = window.localStorage.getItem(storeKey);
    if (lastRaw !== raw) {
      lastRaw = raw;
      lastSnapshot = raw ? prefsSchema.parse(JSON.parse(raw)) : defaults;
    }
  } catch {
    // Fall back to this tab's preferences when browser storage is unavailable.
  }
  return lastSnapshot;
}

function subscribe(listener: () => void) {
  window.addEventListener("storage", listener);
  window.addEventListener(changed, listener);
  return () => {
    window.removeEventListener("storage", listener);
    window.removeEventListener(changed, listener);
  };
}

export function useReader() {
  return useSyncExternalStore(subscribe, current, () => defaults);
}

export function updateReader(
  update: Partial<Preferences> | ((reader: Preferences) => Partial<Preferences>),
) {
  const reader = current();
  lastSnapshot = { ...reader, ...(typeof update === "function" ? update(reader) : update) };
  try {
    const raw = JSON.stringify(lastSnapshot);
    window.localStorage.setItem(storeKey, raw);
    lastRaw = raw;
  } catch {
    // Updates remain usable for the lifetime of the tab.
  }
  window.dispatchEvent(new Event(changed));
}

export function toggleSlug(field: "bookmarks" | "followed", slug: string) {
  updateReader((reader) => ({
    [field]: reader[field].includes(slug)
      ? reader[field].filter((item) => item !== slug)
      : [slug, ...reader[field]].slice(0, 500),
  }));
}

export function markStory(date: string, slug: string, read: boolean) {
  updateReader((reader) => {
    const selected = reader.read[date] ?? [];
    const next = {
      ...reader.read,
      [date]: read ? [...new Set([...selected, slug])] : selected.filter((item) => item !== slug),
    };
    return {
      read: Object.fromEntries(
        Object.entries(next)
          .sort(([left], [right]) => right.localeCompare(left))
          .slice(0, 30),
      ),
    };
  });
}
