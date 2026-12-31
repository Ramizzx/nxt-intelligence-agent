"use client";

import Image from "next/image";
import Link from "next/link";
import {
  ArrowRight,
  AudioLines,
  Bookmark,
  Check,
  Clock3,
  Cpu,
  FlaskConical,
  Gamepad2,
  Orbit,
  TrendingUp,
  Trophy,
} from "lucide-react";
import { Segments } from "@nxt/ui";
import { categories, type Category, type Story } from "@nxt/schemas";
import { markStory, toggleSlug, useReader } from "@/lib/reader";
import { formatDate } from "@/lib/reading";
import { WhyRecommended } from "./recommendations";

const topicIcons = {
  AI: Cpu,
  Technology: AudioLines,
  Science: FlaskConical,
  Business: TrendingUp,
  Sports: Trophy,
  Entertainment: Gamepad2,
};

export function CategoryMark({ category, size = 24 }: { category: Category; size?: number }) {
  const Icon = topicIcons[category];
  return <Icon size={size} strokeWidth={1.5} aria-hidden="true" />;
}

export function TopicFilters({
  value,
  onChange,
}: {
  value: Category | "All";
  onChange: (value: Category | "All") => void;
}) {
  return (
    <Segments
      items={["All", ...categories].map((category) => ({
        value: category as Category | "All",
        label: category,
      }))}
      label="Filter by topic"
      value={value}
      onChange={onChange}
      className="topic-filters"
    />
  );
}

export function BookmarkButton({ story, className = "" }: { story: Story; className?: string }) {
  const saved = useReader().bookmarks.includes(story.slug);
  return (
    <button
      type="button"
      className={`icon-button bookmark-button ${className}`}
      aria-label={`${saved ? "Remove bookmark for" : "Bookmark"} ${story.title}`}
      aria-pressed={saved}
      onClick={() => toggleSlug("bookmarks", story.slug, story)}
    >
      <Bookmark size={18} fill={saved ? "currentColor" : "none"} aria-hidden="true" />
    </button>
  );
}

export function ReadButton({
  story,
  edition,
  full = false,
}: {
  story: Story;
  edition: string;
  full?: boolean;
}) {
  const read = useReader().read[edition]?.includes(story.slug) ?? false;
  return (
    <button
      type="button"
      className={full ? `button ${read ? "secondary" : "primary"}` : "icon-button read-button"}
      aria-label={`${read ? "Mark unread" : "Mark as read"}: ${story.title}`}
      aria-pressed={read}
      onClick={() => markStory(edition, story, !read)}
    >
      <Check size={18} aria-hidden="true" />
      {full && (read ? "Read · undo" : "Mark as read")}
    </button>
  );
}

export function StoryMedia({
  story,
  size = "card",
  sizes: responsiveSizes,
}: {
  story: Story;
  size?: "card" | "thumb" | "hero" | "article";
  sizes?: string;
}) {
  const sizes = {
    card: "(max-width: 600px) 100vw, (max-width: 1040px) 48vw, 350px",
    thumb: "100px",
    hero: "(max-width: 700px) 100vw, 700px",
    article: "(max-width: 720px) 100vw, 500px",
  };
  return (
    <div className={`story-media media-${size}`} data-topic={story.category}>
      {story.art ? (
        <Image
          src={story.art.src}
          alt={size === "thumb" || size === "card" ? "" : story.art.alt}
          fill
          sizes={responsiveSizes ?? sizes[size]}
          preload={size === "hero"}
        />
      ) : (
        <CategoryMark category={story.category} size={size === "thumb" ? 25 : 42} />
      )}
    </div>
  );
}

export function StoryTile({
  story,
  compactOnMobile = false,
}: {
  story: Story;
  compactOnMobile?: boolean;
}) {
  const { locale } = useReader();
  return (
    <article className="story-tile">
      <Link href={`/story/${story.slug}`} className="tile-link">
        <StoryMedia
          story={story}
          sizes={compactOnMobile ? "(max-width: 720px) 76px, 340px" : undefined}
        />
        <div className="tile-copy">
          <div className="story-kicker">{story.category}</div>
          <h3>{story.title}</h3>
          <p>{story.dek}</p>
          <span className="story-date">
            {formatDate(story.published_at, locale)} <span aria-hidden="true">·</span>{" "}
            {story.minutes} min read
          </span>
        </div>
      </Link>
      <BookmarkButton story={story} className="tile-bookmark" />
    </article>
  );
}

export function StoryRow({
  story,
  edition,
  reasons,
  briefingText,
  expanded = false,
}: {
  story: Story;
  edition?: string;
  reasons?: string[];
  briefingText?: string;
  expanded?: boolean;
}) {
  return (
    <article className="story-row">
      <div className="story-row-main">
        <Link href={`/story/${story.slug}`} className="story-row-link">
          <StoryMedia story={story} size="thumb" />
          <div className="row-copy">
            <div className="story-kicker">
              {story.category} <span aria-hidden="true">·</span>{" "}
              <span>{story.minutes} min read</span>
            </div>
            <h3>{story.title}</h3>
            {(briefingText ?? story.dek) && (
              <p>{briefingText ?? (expanded ? story.sections.what.simple : story.dek)}</p>
            )}
          </div>
        </Link>
        {reasons && <WhyRecommended reasons={reasons} />}
      </div>
      <div className="row-actions">
        {edition && <ReadButton edition={edition} story={story} />}
        <BookmarkButton story={story} />
      </div>
    </article>
  );
}

export function Feature({
  story,
  edition,
  reasons,
  briefingText,
}: {
  story: Story;
  edition: string;
  reasons: string[];
  briefingText?: string;
}) {
  return (
    <article className="feature">
      <StoryMedia story={story} size="hero" />
      <div className="feature-overlay" aria-hidden="true" />
      <div className="feature-content">
        <div className="feature-kicker">
          <span className="feature-dot" aria-hidden="true" /> The big story
          <span className="feature-topic">{story.category}</span>
        </div>
        <h2>{story.title}</h2>
        {(briefingText ?? story.dek) && <p>{briefingText ?? story.dek}</p>}
        <div className="feature-actions">
          <Link className="button feature-link" href={`/story/${story.slug}`}>
            Read the story <ArrowRight size={17} aria-hidden="true" />
          </Link>
          <span>
            <Clock3 size={16} aria-hidden="true" /> {story.minutes} min read
          </span>
        </div>
        <WhyRecommended reasons={reasons} />
      </div>
      <div className="feature-bookmark">
        <ReadButton story={story} edition={edition} />
        <BookmarkButton story={story} />
      </div>
    </article>
  );
}

export function RadarPanel({ stories }: { stories: Story[] }) {
  return (
    <aside className="radar-panel" aria-labelledby="radar-panel-heading">
      <div className="radar-heading">
        <div className="radar-mark">
          <Orbit size={21} aria-hidden="true" />
        </div>
        <h2 id="radar-panel-heading">AI Radar</h2>
      </div>
      <p>Models, tools, and research to watch.</p>
      <div className="radar-list">
        {stories.slice(0, 3).map((story) => (
          <Link className="radar-row" key={story.slug} href={`/story/${story.slug}`}>
            <span className="kind-pill">{story.kind}</span>
            <strong>{story.title}</strong>
            <span>{story.sources[0].publisher}</span>
          </Link>
        ))}
      </div>
      <Link href="/radar" className="text-link radar-footer">
        Explore AI Radar <ArrowRight size={16} aria-hidden="true" />
      </Link>
    </aside>
  );
}
