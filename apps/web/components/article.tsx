"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowUpRight,
  Bell,
  BookOpen,
  Clock3,
  Lightbulb,
  Link2,
  Network,
  Share2,
  Sparkles,
  TriangleAlert,
  X,
} from "lucide-react";
import { Segments } from "@nxt/ui";
import { readingModes, sectionLabels, type Catalog, type Story } from "@nxt/schemas";
import { toggleSlug, updateReader, useReader } from "@/lib/reader";
import { formatDate } from "@/lib/reading";
import { BookmarkButton, ReadButton, StoryMedia, StoryTile } from "./stories";
import { EditionBadge } from "./today";
import { StoryVisual } from "./visuals/story-visual";
import { SocialCard } from "./visuals/social-card";
import { StoryFeedback } from "./recommendations";

const sections = Object.entries(sectionLabels) as [keyof typeof sectionLabels, string][];
const sectionIcons = {
  what: BookOpen,
  how: Network,
  why: Lightbulb,
  action: Sparkles,
  limits: TriangleAlert,
};

function ClaimEvidence({ story, field }: { story: Story; field: string }) {
  const ids = story.evidence?.fields[field] ?? [];
  const claims = story.evidence?.claims.filter((claim) => ids.includes(claim.id)) ?? [];
  if (!claims.length) return null;
  return (
    <details className="claim-evidence">
      <summary>Claim evidence</summary>
      <ul>
        {claims.map((claim) => (
          <li key={claim.id}>
            {claim.text}
            {claim.measurement === "vendor_reported" && <small>Vendor-reported result</small>}
            {claim.measurement === "independently_measured" && (
              <small>Independently measured result</small>
            )}
            <ul>
              {story.sources.flatMap((source, index) =>
                claim.source_urls.includes(source.url)
                  ? [
                      <li key={source.url}>
                        <a className="text-link" href={`#story-source-${index + 1}`}>
                          {source.publisher}
                        </a>
                      </li>,
                    ]
                  : [],
              )}
            </ul>
          </li>
        ))}
      </ul>
    </details>
  );
}

function ShareStory({ story }: { story: Story }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const link = useRef<HTMLInputElement>(null);
  const [url, setUrl] = useState("");
  const [message, setMessage] = useState("");

  async function openShare() {
    const address = new URL(`/story/${story.slug}`, window.location.origin).href;
    if (navigator.share) {
      try {
        await navigator.share({ title: story.title, url: address });
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
      }
    }
    setUrl(address);
    setMessage("");
    dialog.current?.showModal();
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setMessage("Link copied.");
    } catch {
      link.current?.select();
      setMessage("Link selected. Use your device’s copy command.");
    }
  }

  return (
    <>
      <button className="button secondary" onClick={openShare} type="button">
        <Share2 size={17} aria-hidden="true" /> Share
      </button>
      <dialog className="modal" ref={dialog} aria-labelledby="share-title">
        <div className="modal-heading">
          <h2 id="share-title">Share this story</h2>
          <button
            className="icon-button"
            type="button"
            aria-label="Close sharing"
            onClick={() => dialog.current?.close()}
          >
            <X size={21} aria-hidden="true" />
          </button>
        </div>
        <div className="search-form">
          <label className="sr-only" htmlFor="share-link">
            Story link
          </label>
          <input id="share-link" readOnly ref={link} value={url} />
          <button className="button primary" type="button" onClick={copy}>
            Copy link
          </button>
        </div>
        <p className="copy-status" role="status">
          {message}
        </p>
      </dialog>
    </>
  );
}

export function ArticleView({
  story,
  date,
  mode,
  related,
}: {
  story: Story;
  date: string;
  mode: Catalog["mode"];
  related: Story[];
}) {
  const reader = useReader();
  const followed = reader.followed.includes(story.slug);
  return (
    <article className="article-page">
      <Link className="text-link back-link" href="/explore">
        <ArrowLeft size={16} aria-hidden="true" /> Back to Explore
      </Link>
      <header className={story.art ? "article-header has-art" : "article-header"}>
        <div className="article-title-block">
          <div className="metadata">
            <span className="story-kicker">{story.category}</span>
            <EditionBadge mode={mode} />
          </div>
          <h1>{story.title}</h1>
          <p>{story.dek}</p>
          <ClaimEvidence story={story} field="dek" />
          <div className="article-meta">
            <time dateTime={story.published_at}>
              {formatDate(story.published_at, reader.locale)}
            </time>
            <span aria-hidden="true">·</span>
            <span>
              <Clock3 size={15} aria-hidden="true" /> {story.minutes} min read
            </span>
            <span aria-hidden="true">·</span>
            <a href="#sources">
              {story.sources.length} {story.sources.length === 1 ? "source" : "sources"}
            </a>
          </div>
        </div>
        {story.art && (
          <figure className="article-figure">
            <StoryMedia story={story} size="article" />
            <figcaption>{story.art.credit}</figcaption>
          </figure>
        )}
        <div className="article-tools">
          <Segments
            label="Reading mode"
            value={reader.mode}
            onChange={(value) => updateReader({ mode: value })}
            items={readingModes.map((value) => ({
              value,
              label: value[0].toUpperCase() + value.slice(1),
            }))}
          />
          <div className="article-actions">
            <BookmarkButton story={story} />
            <button
              className="button secondary"
              type="button"
              aria-pressed={followed}
              onClick={() => toggleSlug("followed", story.slug)}
            >
              <Bell size={17} aria-hidden="true" /> {followed ? "Following" : "Follow"}
            </button>
            <ShareStory story={story} />
            <SocialCard story={story} />
          </div>
        </div>
      </header>

      <div className="article-body">
        <nav className="article-toc" aria-label="In this story">
          <span>In this story</span>
          {story.visual && <a href="#story-visual">Visual explanation</a>}
          {sections.map(([key, label]) => (
            <a href={`#${key}`} key={key}>
              {label}
            </a>
          ))}
          {story.takeaway && <a href="#takeaway">Key takeaway</a>}
          <a href="#sources">Original sources</a>
        </nav>
        <div className="article-sections">
          <StoryVisual story={story} />
          {sections.map(([key, label]) => {
            const Icon = sectionIcons[key];
            return (
              <section className="explanation" id={key} key={key}>
                <div className="step-icon">
                  <Icon size={22} strokeWidth={1.7} aria-hidden="true" />
                </div>
                <h2>{label}</h2>
                <p>{story.sections[key][reader.mode]}</p>
                <ClaimEvidence story={story} field={`${reader.mode}.${key}`} />
              </section>
            );
          })}
          {story.takeaway && (
            <section className="explanation" id="takeaway">
              <div className="step-icon">
                <Lightbulb size={22} aria-hidden="true" />
              </div>
              <h2>Key takeaway</h2>
              <p>{story.takeaway[reader.mode]}</p>
              <ClaimEvidence story={story} field={`${reader.mode}.takeaway`} />
            </section>
          )}
          <section id="sources" className="sources">
            <h2>Original sources</h2>
            {story.sources.map((source, index) => (
              <a
                key={source.url}
                id={`story-source-${index + 1}`}
                href={source.url}
                target="_blank"
                rel="noreferrer"
                className="source-link"
              >
                <span className="source-icon">
                  <Link2 size={17} aria-hidden="true" />
                </span>
                <span>
                  <strong>{source.title}</strong>
                  <small>
                    {source.publisher}
                    {source.author && <> · {source.author}</>}
                  </small>
                </span>
                <ArrowUpRight size={18} aria-hidden="true" />
              </a>
            ))}
          </section>
          <div className="article-bottom">
            <ReadButton story={story} edition={date} full />
            <Link href={`/ask?story=${story.slug}`} className="button secondary">
              <Sparkles size={17} aria-hidden="true" /> Ask about this story
            </Link>
          </div>
          <StoryFeedback key={story.slug} story={story} />
        </div>
      </div>
      {related.length > 0 && (
        <section className="related">
          <div className="section-heading">
            <h2>Related stories</h2>
          </div>
          <div className="tile-grid">
            {related.map((item) => (
              <StoryTile key={item.slug} story={item} />
            ))}
          </div>
        </section>
      )}
    </article>
  );
}
