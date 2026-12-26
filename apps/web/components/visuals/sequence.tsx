"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Brain,
  Check,
  Database,
  Globe,
  Laptop,
  Lightbulb,
  Pause,
  Play,
  ScanSearch,
} from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import type { Story, VisualGlyph, VisualStep } from "@nxt/schemas";
import { VisualEvidence } from "./evidence";
import styles from "./story-visual.module.css";

const glyphs = {
  input: BookOpen,
  process: Brain,
  output: Lightbulb,
  review: Check,
  storage: Database,
  network: Globe,
  device: Laptop,
  science: ScanSearch,
};
const subscribeHydration = () => () => undefined;

export function GlyphIcon({
  name,
  size = 22,
  x,
  y,
}: {
  name: VisualGlyph;
  size?: number;
  x?: number;
  y?: number;
}) {
  const Icon = glyphs[name];
  return <Icon width={size} height={size} x={x} y={y} strokeWidth={1.6} aria-hidden="true" />;
}

export function StepDetail({ step, story }: { step: VisualStep; story: Story }) {
  return (
    <div className={styles.detail}>
      <div aria-live="polite">
        <h3>{step.label}</h3>
        <p>{step.detail}</p>
      </div>
      <VisualEvidence story={story} refs={step.evidence} />
    </div>
  );
}

function ProcessGraphic({
  steps,
  active,
  animate,
}: {
  steps: VisualStep[];
  active: number;
  animate: boolean;
}) {
  const drawingWidth = 620;
  const offset = 64;
  const gap = (drawingWidth - 2 * offset) / (steps.length - 1);
  return (
    <svg viewBox="0 0 620 118" className={styles.processGraphic} aria-hidden="true">
      <line
        x1={offset}
        y1={58}
        x2={drawingWidth - offset}
        y2={58}
        stroke="var(--strong-line)"
        strokeWidth={2}
      />
      {steps.slice(1).map((step, index) => {
        const x = offset + gap * (index + 0.5);
        return (
          <path
            key={step.id}
            d={`M${x - 5} 53 L${x} 58 L${x - 5} 63`}
            fill="none"
            stroke="var(--muted)"
            strokeWidth={2}
          />
        );
      })}
      <motion.circle
        cy={58}
        r={38}
        fill="var(--visual-highlight)"
        initial={false}
        animate={{ cx: offset + gap * active }}
        transition={{ duration: animate ? 0.42 : 0, ease: "easeInOut" }}
      />
      {steps.map((step, index) => {
        const x = offset + index * gap;
        return (
          <g key={step.id} color={index === active ? "var(--visual-accent)" : "var(--muted)"}>
            <circle
              cx={x}
              cy={58}
              r={29}
              fill="var(--paper)"
              stroke="currentColor"
              strokeWidth={index === active ? 2 : 1}
            />
            <GlyphIcon name={step.glyph} size={26} x={x - 13} y={45} />
          </g>
        );
      })}
    </svg>
  );
}

function ConceptGraphic({
  step,
  active,
  animate,
}: {
  step: VisualStep;
  active: number;
  animate: boolean;
}) {
  return (
    <svg viewBox="0 0 620 176" className={styles.conceptGraphic} aria-hidden="true">
      <path
        d="M32 88h556 M310 18v140"
        fill="none"
        stroke="var(--strong-line)"
        strokeDasharray="3 7"
      />
      <circle cx="310" cy="88" r="67" fill="none" stroke="var(--strong-line)" />
      <circle cx="310" cy="88" r="56" fill="var(--visual-highlight)" />
      <motion.circle
        cx="310"
        cy="88"
        r="46"
        fill="var(--paper)"
        stroke="var(--visual-accent)"
        strokeWidth="2"
        initial={false}
        animate={{ opacity: active % 2 ? 0.64 : 1 }}
        transition={{ duration: animate ? 0.36 : 0 }}
      />
      <g color="var(--visual-accent)">
        <GlyphIcon name={step.glyph} size={42} x={289} y={67} />
      </g>
      <circle cx="32" cy="88" r="4" fill="var(--visual-accent)" />
      <circle cx="588" cy="88" r="4" fill="var(--visual-accent)" />
    </svg>
  );
}

export function AnimatedSequence({
  steps,
  story,
  kind,
}: {
  steps: VisualStep[];
  story: Story;
  kind: "workflow" | "concept" | "steps";
}) {
  const [active, setActive] = useState(0);
  const [playing, setPlaying] = useState(false);
  const hydrated = useSyncExternalStore(
    subscribeHydration,
    () => true,
    () => false,
  );
  const reduced = useReducedMotion();
  const canAnimate = hydrated && kind !== "steps" && !reduced;
  const playerRunning = playing && canAnimate;

  useEffect(() => {
    if (!playerRunning) return;
    const timeout = window.setTimeout(() => {
      if (active === steps.length - 1) setPlaying(false);
      else setActive(active + 1);
    }, 1600);
    return () => window.clearTimeout(timeout);
  }, [active, playerRunning, steps.length]);

  function select(index: number) {
    setPlaying(false);
    setActive(index);
  }

  function play() {
    if (playerRunning) {
      setPlaying(false);
      return;
    }
    if (active === steps.length - 1) setActive(0);
    setPlaying(true);
  }

  return (
    <>
      <div className={styles.stage}>
        {kind === "concept" ? (
          <ConceptGraphic step={steps[active]} active={active} animate={canAnimate} />
        ) : (
          <ProcessGraphic steps={steps} active={active} animate={canAnimate} />
        )}
        <ol className={styles.steps} role="list" aria-label="Explanation steps">
          {steps.map((step, index) => (
            <li key={step.id}>
              <button
                type="button"
                disabled={!hydrated}
                aria-pressed={index === active}
                onClick={() => select(index)}
              >
                <GlyphIcon name={step.glyph} size={16} />
                {step.label}
              </button>
            </li>
          ))}
        </ol>
      </div>
      <div className={styles.player} role="group" aria-label="Explanation playback">
        <button
          type="button"
          className="icon-button"
          disabled={!hydrated || active === 0}
          aria-label="Previous step"
          onClick={() => select(active - 1)}
        >
          <ArrowLeft size={18} aria-hidden="true" />
        </button>
        <span>
          Step {active + 1} of {steps.length}
        </span>
        <button
          type="button"
          className="icon-button"
          disabled={!hydrated || active === steps.length - 1}
          aria-label="Next step"
          onClick={() => select(active + 1)}
        >
          <ArrowRight size={18} aria-hidden="true" />
        </button>
        {canAnimate && (
          <button className="button secondary" type="button" onClick={play}>
            {playerRunning ? (
              <>
                <Pause size={16} aria-hidden="true" /> Pause animation
              </>
            ) : (
              <>
                <Play size={16} aria-hidden="true" /> Play animation
              </>
            )}
          </button>
        )}
      </div>
      <StepDetail step={steps[active]} story={story} />
    </>
  );
}
