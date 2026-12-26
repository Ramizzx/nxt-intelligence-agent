"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Download, ImageDown, X } from "lucide-react";
import { Segments } from "@nxt/ui";
import type { Story } from "@nxt/schemas";
import {
  cardContent,
  cardDownload,
  cardFormats,
  drawSocialCard,
  type CardFormat,
} from "@/lib/social-card";
import styles from "./social-card.module.css";

export function SocialCard({ story }: { story: Story }) {
  const title = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [open, setOpen] = useState(false);
  const [format, setFormat] = useState<CardFormat>("linkedin");
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const content = useMemo(() => cardContent(story), [story]);
  const dimensions = cardFormats[format];

  useEffect(() => {
    if (!open) return;
    let active = true;
    void document.fonts.ready.then(() => {
      if (!active || !canvas.current) return;
      try {
        drawSocialCard(canvas.current, content, format, getComputedStyle(document.body).fontFamily);
        setReady(true);
      } catch {
        setError("The card preview could not be created.");
      }
    });
    return () => {
      active = false;
    };
  }, [open, content, format]);

  function show() {
    setReady(false);
    setMessage("");
    setError("");
    setOpen(true);
    dialog.current?.showModal();
  }

  function choose(next: CardFormat) {
    if (next === format) return;
    setReady(false);
    setMessage("");
    setError("");
    setFormat(next);
  }

  async function download() {
    if (!canvas.current || !ready) return;
    setSaving(true);
    setMessage("");
    setError("");
    try {
      await cardDownload(canvas.current, `nxt-${story.slug}-${format}.png`);
      setMessage("PNG download started.");
    } catch {
      setError("The PNG download failed. Try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <button type="button" className="button secondary" onClick={show}>
        <ImageDown size={17} aria-hidden="true" /> Social card
      </button>
      <dialog
        className={`modal ${styles.dialog}`}
        ref={dialog}
        aria-labelledby={title}
        onClose={() => setOpen(false)}
      >
        <div className="modal-heading">
          <h2 id={title}>Share an intelligence card</h2>
          <button
            type="button"
            aria-label="Close social card"
            className="icon-button"
            onClick={() => dialog.current?.close()}
          >
            <X size={21} aria-hidden="true" />
          </button>
        </div>
        <Segments
          items={[
            { value: "linkedin", label: cardFormats.linkedin.label },
            { value: "x", label: cardFormats.x.label },
          ]}
          value={format}
          onChange={choose}
          label="Social card format"
        />
        <figure className={styles.preview}>
          <canvas
            ref={canvas}
            width={dimensions.width}
            height={dimensions.height}
            aria-hidden="true"
          />
          <figcaption className="sr-only">
            <strong>NXT. {content.headline}</strong>
            <ol>
              {content.insights.map((insight) => (
                <li key={insight.field}>
                  {insight.label}. {insight.text}
                </li>
              ))}
            </ol>
            <p>Sources · {content.sources.join(", ")}</p>
          </figcaption>
        </figure>
        <div className={styles.actions}>
          <p>
            {dimensions.width} × {dimensions.height} · PNG
          </p>
          <button
            type="button"
            className="button primary"
            onClick={() => void download()}
            disabled={!ready || saving}
          >
            <Download size={17} aria-hidden="true" /> Download PNG
          </button>
        </div>
        {message && <p role="status">{message}</p>}
        {error && <p role="alert">{error}</p>}
      </dialog>
    </>
  );
}
