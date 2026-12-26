"use client";

import { useId } from "react";
import Image from "next/image";
import { MotionConfig } from "motion/react";
import { visualMedia, type Story, type VisualSpec } from "@nxt/schemas";
import { BenchmarkChart } from "./benchmark";
import { VisualEvidence } from "./evidence";
import { AnimatedSequence } from "./sequence";
import { BeforeAfter, NetworkView, TimelineView } from "./structure";
import styles from "./story-visual.module.css";

const kinds = {
  workflow: "Process diagram",
  concept: "Educational animation",
  steps: "Illustrated steps",
  timeline: "Technology timeline",
  before_after: "Illustrative comparison",
  architecture: "Architecture diagram",
  knowledge_map: "Knowledge map",
};
const origins = {
  illustration: "Licensed illustration",
  documentary: "Documentary observation",
  product_screenshot: "Actual product screenshot",
};

function Media({ visual }: { visual: Extract<VisualSpec, { type: "media" }> }) {
  const asset = visualMedia[visual.asset_id];
  if (!asset) return null;
  return (
    <div className={styles.media}>
      {asset.kind === "image" ? (
        <Image
          src={asset.src}
          width={asset.width}
          height={asset.height}
          alt={asset.alt}
          sizes="(max-width: 720px) 100vw, 640px"
        />
      ) : (
        <>
          <video controls playsInline preload="metadata" src={asset.src} aria-label={asset.alt}>
            <track kind="captions" src={asset.captions} srcLang="en" label="English" default />
          </video>
          <details>
            <summary>Read the transcript</summary>
            <p>{asset.transcript}</p>
          </details>
        </>
      )}
      <p className={styles.credit}>
        <a href={asset.url} target="_blank" rel="noreferrer">
          {asset.credit}
        </a>
        {" · "}
        <a href={asset.license_url} target="_blank" rel="noreferrer">
          {asset.license}
        </a>
      </p>
    </div>
  );
}

export function StoryVisual({ story }: { story: Story }) {
  const title = useId();
  const description = useId();
  const visual = story.visual;
  if (!visual) return null;
  if (visual.type === "benchmark") return <BenchmarkChart story={story} visual={visual} />;
  const asset = visual.type === "media" ? visualMedia[visual.asset_id] : null;
  if (visual.type === "media" && !asset) return null;

  return (
    <section id="story-visual" className={styles.visual} aria-labelledby={title}>
      <header className={styles.heading}>
        <div>
          <p className={styles.kicker}>
            {visual.type === "media" ? origins[asset!.origin] : kinds[visual.type]}
          </p>
          <h2 id={title}>{visual.title}</h2>
        </div>
      </header>
      <figure aria-labelledby={title} aria-describedby={description} className={styles.fig}>
        <p className="sr-only" id={description}>
          {visual.accessibility_description}
        </p>
        <MotionConfig reducedMotion="user">
          {"steps" in visual && (
            <AnimatedSequence steps={visual.steps} story={story} kind={visual.type} />
          )}
          {visual.type === "timeline" && <TimelineView visual={visual} story={story} />}
          {visual.type === "before_after" && <BeforeAfter visual={visual} story={story} />}
          {"nodes" in visual && <NetworkView visual={visual} story={story} />}
          {visual.type === "media" && <Media visual={visual} />}
        </MotionConfig>
        <figcaption className={styles.captionNote}>{visual.caption}</figcaption>
      </figure>
      {asset && <VisualEvidence story={story} refs={visual.evidence} exclude={asset.url} />}
    </section>
  );
}
