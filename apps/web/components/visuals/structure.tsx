"use client";

import { useId, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { Segments } from "@nxt/ui";
import type { Story, VisualSpec } from "@nxt/schemas";
import { useReader } from "@/lib/reader";
import { formatDate } from "@/lib/reading";
import { GlyphIcon, StepDetail } from "./sequence";
import styles from "./story-visual.module.css";

type Timeline = Extract<VisualSpec, { type: "timeline" }>;
type Comparison = Extract<VisualSpec, { type: "before_after" }>;
type Network = Extract<VisualSpec, { type: "architecture" | "knowledge_map" }>;

export function TimelineView({ visual, story }: { visual: Timeline; story: Story }) {
  const [selected, setSelected] = useState(0);
  const { locale } = useReader();
  return (
    <>
      <ol className={styles.timeline} role="list" aria-label="Technology milestones">
        {visual.milestones.map((item, index) => (
          <li key={item.id}>
            <button
              type="button"
              aria-pressed={index === selected}
              onClick={() => setSelected(index)}
            >
              <time dateTime={item.date}>{formatDate(item.date, locale)}</time>
              <strong>{item.label}</strong>
            </button>
          </li>
        ))}
      </ol>
      <StepDetail step={visual.milestones[selected]} story={story} />
    </>
  );
}

export function BeforeAfter({ visual, story }: { visual: Comparison; story: Story }) {
  const [side, setSide] = useState<"before" | "after">("before");
  const reduced = useReducedMotion();
  const step = visual[side];
  return (
    <>
      <Segments
        items={[
          { value: "before", label: visual.before.label },
          { value: "after", label: visual.after.label },
        ]}
        value={side}
        onChange={setSide}
        label="Before and after"
      />
      <div className={styles.comparisonStage}>
        <svg viewBox="0 0 620 160" aria-hidden="true">
          <path
            d="M86 80h448"
            fill="none"
            stroke="var(--strong-line)"
            strokeWidth="2"
            strokeDasharray="4 8"
          />
          <motion.rect
            x="0"
            y="29"
            width="124"
            height="102"
            rx="10"
            fill="var(--visual-highlight)"
            initial={false}
            animate={{ x: side === "before" ? 248 : 24, width: side === "before" ? 124 : 572 }}
            transition={{ duration: reduced ? 0 : 0.38, ease: "easeInOut" }}
          />
          <g color="var(--visual-accent)">
            <GlyphIcon name="input" x={72} y={64} size={32} />
            <GlyphIcon name={step.glyph} x={294} y={64} size={32} />
            <GlyphIcon name="output" x={518} y={64} size={32} />
          </g>
        </svg>
        <p aria-hidden="true">{step.label}</p>
      </div>
      <StepDetail step={step} story={story} />
    </>
  );
}

export function NetworkView({ visual, story }: { visual: Network; story: Story }) {
  const [selected, setSelected] = useState(visual.nodes[0].id);
  const arrow = useId().replace(/[^\w-]/g, "");
  const step = visual.nodes.find((item) => item.id === selected) ?? visual.nodes[0];
  const places = new Map(
    visual.nodes.map(
      (node, index) =>
        [
          node.id,
          {
            x: index === 0 ? 24 : 76,
            y: index === 0 ? 50 : 10 + (80 * (index - 0.5)) / (visual.nodes.length - 1),
          },
        ] as const,
    ),
  );
  const connected = visual.connections.filter(
    (edge) => edge.source === selected || edge.target === selected,
  );
  return (
    <>
      <div
        className={styles.network}
        role="group"
        aria-label={
          visual.type === "architecture" ? "Architecture components" : "Knowledge map topics"
        }
      >
        <svg
          className={styles.edges}
          viewBox="0 0 620 240"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <defs>
            <marker id={arrow} markerWidth="10" markerHeight="10" refX="9" refY="5" orient="auto">
              <path d="M0 1 L9 5 L0 9 Z" fill="var(--muted)" />
            </marker>
          </defs>
          {visual.connections.map((edge) => {
            const from = places.get(edge.source);
            const to = places.get(edge.target);
            if (!from || !to) return null;
            const direction = from.x <= to.x ? 1 : -1;
            const start = (from.x + direction * 13) * 6.2;
            const end = (to.x - direction * 17) * 6.2;
            const center = (start + end) / 2;
            const active = edge.source === selected || edge.target === selected;
            return (
              <path
                key={edge.source + edge.target}
                d={`M${start},${from.y * 2.4} C${center},${from.y * 2.4} ${center},${to.y * 2.4} ${end},${to.y * 2.4}`}
                fill="none"
                stroke={active ? "var(--visual-accent)" : "var(--strong-line)"}
                strokeWidth="1.5"
                vectorEffect="non-scaling-stroke"
                markerEnd={visual.type === "architecture" ? `url(#${arrow})` : undefined}
              />
            );
          })}
        </svg>
        {visual.nodes.map((node) => {
          const place = places.get(node.id)!;
          return (
            <button
              type="button"
              className={styles.node}
              aria-pressed={node.id === selected}
              key={node.id}
              style={{ left: place.x + "%", top: place.y + "%" }}
              onClick={() => setSelected(node.id)}
            >
              <GlyphIcon name={node.glyph} size={18} />
              <span>{node.label}</span>
            </button>
          );
        })}
      </div>
      <StepDetail step={step} story={story} />
      <ul className={styles.connections} aria-label="Connected components">
        {connected.map((edge) => (
          <li key={edge.source + edge.target}>
            {visual.nodes.find((node) => node.id === edge.source)?.label} →{" "}
            {visual.nodes.find((node) => node.id === edge.target)?.label}
            <span>{edge.label}</span>
          </li>
        ))}
      </ul>
    </>
  );
}
