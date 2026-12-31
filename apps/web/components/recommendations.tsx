"use client";

import { useRef, useState } from "react";
import { ThumbsDown, ThumbsUp } from "lucide-react";
import type { Story } from "@nxt/schemas";
import { giveFeedback, rateUsefulness, resetPersonalization, useReader } from "@/lib/reader";

export function WhyRecommended({ reasons }: { reasons: string[] }) {
  return (
    <details className="recommendation-reasons">
      <summary>Why this story?</summary>
      <ul>
        {reasons.map((reason) => (
          <li key={reason}>{reason}</li>
        ))}
      </ul>
    </details>
  );
}

export function StoryFeedback({ story }: { story: Story }) {
  const profile = useReader().personalization;
  const selected = profile.feedback.find((item) => item.slug === story.slug)?.choice;
  const useful = profile.usefulness.find((item) => item.slug === story.slug)?.choice;
  const [undo, setUndo] = useState(false);

  return (
    <section className="story-feedback" aria-labelledby="story-feedback-title">
      <h2 id="story-feedback-title">Shape your briefing</h2>
      <div className="feedback-actions" role="group" aria-label="Story feedback">
        <button
          type="button"
          className="button secondary"
          aria-pressed={selected === "more"}
          onClick={() => {
            setUndo(selected === "more");
            giveFeedback(story, "more");
          }}
        >
          <ThumbsUp size={17} aria-hidden="true" /> More like this
        </button>
        <button
          type="button"
          className="button secondary"
          aria-pressed={selected === "less"}
          onClick={() => {
            setUndo(selected === "less");
            giveFeedback(story, "less");
          }}
        >
          <ThumbsDown size={17} aria-hidden="true" /> Less like this
        </button>
      </div>
      <p className="feedback-status" role="status">
        {selected === "more"
          ? "Similar stories will get more priority."
          : selected === "less"
            ? "Similar stories will get less priority."
            : undo
              ? "Feedback removed."
              : ""}
      </p>
      <div
        className="feedback-actions usefulness-controls"
        role="group"
        aria-label="Was this story useful?"
      >
        <span>Was this useful?</span>
        <button
          type="button"
          className="button secondary"
          aria-pressed={useful === "useful"}
          onClick={() => rateUsefulness(story, "useful")}
        >
          Useful
        </button>
        <button
          type="button"
          className="button secondary"
          aria-pressed={useful === "not-useful"}
          onClick={() => rateUsefulness(story, "not-useful")}
        >
          Not useful
        </button>
      </div>
    </section>
  );
}

export function PersonalizationReset() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [message, setMessage] = useState("");

  return (
    <div className="settings-field" id="personalization">
      <span>Personalization</span>
      <p>NXT uses your interests, bookmarks, reading history, and feedback on this device.</p>
      <button
        type="button"
        className="button secondary"
        onClick={() => {
          setMessage("");
          dialog.current?.showModal();
        }}
      >
        Reset personalization
      </button>
      {message && <p role="status">{message}</p>}
      <dialog
        ref={dialog}
        className="modal personalization-dialog"
        aria-labelledby="reset-title"
        aria-describedby="reset-description"
      >
        <h2 id="reset-title">Reset personalization?</h2>
        <p id="reset-description">
          Clear your interests, feedback, and learned preferences. NXT will start learning from new
          activity.
        </p>
        <div className="feedback-actions">
          <button
            type="button"
            className="button secondary"
            onClick={() => dialog.current?.close()}
          >
            Cancel
          </button>
          <button
            type="button"
            className="button primary"
            onClick={() => {
              resetPersonalization();
              dialog.current?.close();
              setMessage("Personalization reset.");
            }}
          >
            Reset personalization
          </button>
        </div>
      </dialog>
    </div>
  );
}
