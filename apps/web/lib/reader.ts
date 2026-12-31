"use client";

import { useSyncExternalStore } from "react";
import { categories, radarKeySchema, readingModes, slugSchema, type Story } from "@nxt/schemas";
import { z } from "zod";
import { companies, professions } from "./reader-profile";

export const storeKey = "nxt-reader-v1";
const changed = "nxt-reader-changed";
const reading = z.record(z.string(), z.array(slugSchema));
const topic = z.object({
  slug: slugSchema,
  category: z.enum(categories),
  tags: z.array(z.string().max(120)).max(12),
});
const feedback = z.enum(["more", "less"]);
const usefulness = z.enum(["useful", "not-useful"]);
const personalizationDefaults = {
  topics: [],
  feedback: [],
  usefulness: [],
  sinceReset: null,
};
const personalizationSchema = z
  .object({
    topics: z.array(topic).max(500).catch([]),
    feedback: z
      .array(z.object({ slug: slugSchema, choice: feedback }))
      .max(100)
      .catch([]),
    usefulness: z
      .array(z.object({ slug: slugSchema, choice: usefulness }))
      .max(100)
      .catch([]),
    sinceReset: z
      .object({ bookmarks: z.array(slugSchema).max(500), read: reading })
      .nullable()
      .catch(null),
  })
  .catch(personalizationDefaults);
const prefsSchema = z.object({
  name: z.string().max(30).catch(""),
  interests: z.array(z.enum(categories)).max(6).catch(["AI", "Technology"]),
  preferredCategories: z.array(z.enum(categories)).max(6).catch([]),
  profession: z.enum(professions.map(({ value }) => value)).catch(""),
  followedCompanies: z.array(z.enum(companies)).max(companies.length).catch([]),
  followedTopics: z.array(z.string().trim().min(1).max(60)).max(12).catch([]),
  audioEnabled: z.boolean().catch(true),
  useActivity: z.boolean().catch(true),
  mode: z.enum(readingModes).catch("simple"),
  locale: z.enum(["en-US", "en-GB"]).catch("en-US"),
  theme: z.enum(["system", "light", "dark"]).catch("system"),
  duration: z.union([z.literal(1), z.literal(5), z.literal(10)]).catch(5),
  bookmarks: z.array(slugSchema).catch([]),
  followed: z.array(slugSchema).catch([]),
  read: reading.catch({}),
  personalization: personalizationSchema,
  radarWatch: z
    .array(
      z.object({
        id: radarKeySchema,
        acknowledged: z.iso.date(),
        name: z.string().min(1).max(640),
      }),
    )
    .max(100)
    .catch([]),
});

export type Preferences = z.infer<typeof prefsSchema>;
export type Feedback = z.infer<typeof feedback>;
type StoryTopic = z.infer<typeof topic>;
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

function rememberTopic(topics: StoryTopic[], story: StoryTopic): StoryTopic[] {
  const { slug, category, tags } = story;
  const labels = tags.map((tag) => tag.trim().slice(0, 120)).filter(Boolean);
  return [{ slug, category, tags: labels }, ...topics.filter((item) => item.slug !== slug)].slice(
    0,
    500,
  );
}

export function toggleSlug(field: "bookmarks" | "followed", slug: string, story?: Story) {
  updateReader((reader) => {
    const removing = reader[field].includes(slug);
    const items = removing
      ? reader[field].filter((item) => item !== slug)
      : [slug, ...reader[field]].slice(0, 500);
    if (field === "followed") return { followed: items };
    const profile = reader.personalization;
    return {
      bookmarks: items,
      personalization: {
        ...profile,
        topics: story && !removing ? rememberTopic(profile.topics, story) : profile.topics,
        sinceReset: profile.sinceReset && {
          ...profile.sinceReset,
          bookmarks: items.filter(
            (item) => item === slug || profile.sinceReset?.bookmarks.includes(item),
          ),
        },
      },
    };
  });
}

function changeReading(history: Preferences["read"], date: string, slug: string, read: boolean) {
  const selected = history[date] ?? [];
  const next = {
    ...history,
    [date]: read ? [...new Set([...selected, slug])] : selected.filter((item) => item !== slug),
  };
  return Object.fromEntries(
    Object.entries(next)
      .filter(([, items]) => items.length > 0)
      .sort(([left], [right]) => right.localeCompare(left))
      .slice(0, 30),
  );
}

export function markStory(date: string, story: Story, read: boolean) {
  updateReader((reader) => {
    const profile = reader.personalization;
    return {
      read: changeReading(reader.read, date, story.slug, read),
      personalization: {
        ...profile,
        topics: read ? rememberTopic(profile.topics, story) : profile.topics,
        sinceReset: profile.sinceReset && {
          ...profile.sinceReset,
          read: changeReading(profile.sinceReset.read, date, story.slug, read),
        },
      },
    };
  });
}

export function giveFeedback(story: Story, choice: Feedback) {
  updateReader(({ personalization }) => {
    const existing = personalization.feedback.find((item) => item.slug === story.slug);
    const remaining = personalization.feedback.filter((item) => item.slug !== story.slug);
    const undo = existing?.choice === choice;
    return {
      personalization: {
        ...personalization,
        topics: undo ? personalization.topics : rememberTopic(personalization.topics, story),
        feedback: undo ? remaining : [{ slug: story.slug, choice }, ...remaining].slice(0, 100),
      },
    };
  });
}

export function rateUsefulness(story: Story, choice: z.infer<typeof usefulness>) {
  updateReader(({ personalization }) => {
    const existing = personalization.usefulness.find((item) => item.slug === story.slug);
    const others = personalization.usefulness.filter((item) => item.slug !== story.slug);
    return {
      personalization: {
        ...personalization,
        topics: rememberTopic(personalization.topics, story),
        usefulness: (existing?.choice === choice
          ? others
          : [{ slug: story.slug, choice }, ...others]
        ).slice(0, 100),
      },
    };
  });
}

export function resetPersonalization() {
  updateReader({
    interests: [],
    preferredCategories: [],
    profession: "",
    followedCompanies: [],
    followedTopics: [],
    personalization: {
      topics: [],
      feedback: [],
      usefulness: [],
      sinceReset: { bookmarks: [], read: {} },
    },
  });
}

export function toggleCompany(company: Preferences["followedCompanies"][number]) {
  updateReader(({ followedCompanies }) => ({
    followedCompanies: followedCompanies.includes(company)
      ? followedCompanies.filter((item) => item !== company)
      : [...followedCompanies, company],
  }));
}

export function clearDeviceReader() {
  lastRaw = null;
  lastSnapshot = defaults;
  try {
    window.localStorage.removeItem(storeKey);
    window.sessionStorage.removeItem("nxt-ask-demo-history-v1");
  } catch {
    // The in-memory preferences have also been cleared.
  }
  window.dispatchEvent(new Event(changed));
}

export function exportDeviceReader() {
  let demoHistory: unknown = [];
  try {
    demoHistory = JSON.parse(window.sessionStorage.getItem("nxt-ask-demo-history-v1") ?? "[]");
  } catch {
    // Reader preferences can still be exported.
  }
  return {
    version: 1,
    exported_at: new Date().toISOString(),
    reader: current(),
    demo_history: demoHistory,
  };
}

export function toggleRadarWatch(id: string, name: string, acknowledged: string) {
  updateReader(({ radarWatch }) => ({
    radarWatch: radarWatch.some((item) => item.id === id)
      ? radarWatch.filter((item) => item.id !== id)
      : [{ id, name, acknowledged }, ...radarWatch].slice(0, 100),
  }));
}

export function acknowledgeRadarUpdates(id: string, date: string) {
  updateReader(({ radarWatch }) => ({
    radarWatch: radarWatch.map((item) =>
      item.id === id && item.acknowledged < date ? { ...item, acknowledged: date } : item,
    ),
  }));
}
