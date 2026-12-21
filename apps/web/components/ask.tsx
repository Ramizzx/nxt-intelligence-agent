"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { ArrowRight, ArrowUp, ArrowUpRight, RotateCcw, Sparkles } from "lucide-react";
import { PageHeading } from "@nxt/ui";
import { askResponseSchema, type AskResponse, type Catalog, type Story } from "@nxt/schemas";
import { useReader } from "@/lib/reader";
import { EditionBadge } from "./today";

type Turn = { question: string; reply?: AskResponse };

export function AskView({ catalog, story }: { catalog: Catalog; story: Story | null }) {
  const reader = useReader();
  const [input, setInput] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const context =
    [...turns].reverse().find((turn) => turn.reply?.matched_story)?.reply?.matched_story ??
    story?.slug;
  const suggestions = story
    ? ["What happened in this story?", "How does it work?", "What are its limitations?"]
    : catalog.mode === "demo"
      ? ["Can gpt-oss run on a laptop?", "How did Webb spot TWA 7?", "Why does Genie 3 matter?"]
      : catalog.stories.slice(0, 3).map((item) => `Tell me about ${item.title}`);

  useEffect(() => () => pending.current?.abort(), []);

  async function send(question: string, retry = false) {
    if (pending.current || question.trim().length < 3) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError("");
    if (!retry) {
      setTurns((previous) => [...previous, { question }]);
      setInput("");
    }
    try {
      const response = await fetch("/api/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question, mode: reader.mode, context_slug: context }),
        signal: controller.signal,
      });
      if (!response.ok) throw new Error("Answer unavailable");
      const result = askResponseSchema.parse(await response.json());
      setTurns((previous) =>
        previous.map((item, index) =>
          index === previous.length - 1 ? { ...item, reply: result } : item,
        ),
      );
    } catch {
      if (!controller.signal.aborted)
        setError("The answer couldn’t load. You can retry your question.");
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        setBusy(false);
      }
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void send(input.trim());
  }

  function clear() {
    pending.current?.abort();
    pending.current = null;
    setTurns([]);
    setError("");
    setBusy(false);
    setInput("");
    field.current?.focus();
  }

  return (
    <div className="ask-page">
      <PageHeading title="Ask NXT" eyebrow={<EditionBadge mode={catalog.mode} />}>
        Dig into a story or ask a follow-up. Every supported answer comes with sources.
      </PageHeading>
      <div className="ask-panel">
        <div className="ask-panel-heading">
          <span className="ask-mark">
            <Sparkles size={22} aria-hidden="true" />
          </span>
          <div>
            <h2>Conversation</h2>
            <p>{story ? `About ${story.title}` : "Grounded in the current edition"}</p>
          </div>
          {turns.length > 0 && (
            <button
              type="button"
              className="icon-button"
              aria-label="Start new conversation"
              onClick={clear}
            >
              <RotateCcw size={18} aria-hidden="true" />
            </button>
          )}
        </div>
        {turns.length === 0 && suggestions.length > 0 && (
          <div className="ask-suggestions">
            <h3>Start with a question</h3>
            {suggestions.map((question) => (
              <button type="button" key={question} onClick={() => void send(question)}>
                {question}
                <ArrowRight size={16} aria-hidden="true" />
              </button>
            ))}
          </div>
        )}
        <div
          className="conversation"
          role="log"
          aria-label="Conversation messages"
          aria-live="polite"
        >
          {turns.map((turn, index) => (
            <div key={index} className="chat-turn">
              <div className="user-message">
                <span className="sr-only">You: </span>
                {turn.question}
              </div>
              {turn.reply && (
                <div className="assistant-message">
                  <span className="answer-label">
                    <Sparkles size={16} aria-hidden="true" /> NXT.
                  </span>
                  <p>{turn.reply.answer}</p>
                  {turn.reply.citations.length > 0 && (
                    <ul className="citations" aria-label="Cited sources">
                      {turn.reply.citations.map((citation) => (
                        <li key={`${citation.story_slug}:${citation.url}`}>
                          <a href={citation.url} target="_blank" rel="noreferrer">
                            {citation.publisher} · {citation.title}{" "}
                            <ArrowUpRight size={15} aria-hidden="true" />
                          </a>
                        </li>
                      ))}
                    </ul>
                  )}
                  {turn.reply.matched_story && (
                    <Link className="text-link" href={`/story/${turn.reply.matched_story}`}>
                      Read the story <ArrowRight size={16} aria-hidden="true" />
                    </Link>
                  )}
                </div>
              )}
            </div>
          ))}
          {busy && (
            <p className="assistant-message" role="status">
              Checking the edition’s sources…
            </p>
          )}
        </div>
        {error && (
          <div className="ask-error" role="alert">
            <p>{error}</p>
            <button
              className="button secondary"
              type="button"
              onClick={() => void send(turns.at(-1)?.question ?? "", true)}
            >
              Try again
            </button>
          </div>
        )}
        <form className="ask-form" onSubmit={submit}>
          <label htmlFor="question" className="sr-only">
            Ask a question
          </label>
          <textarea
            ref={field}
            id="question"
            value={input}
            rows={2}
            maxLength={500}
            onChange={(event) => setInput(event.target.value)}
            placeholder="What are you curious about?"
          />
          <button
            className="button primary send-button"
            type="submit"
            aria-label="Send question"
            disabled={busy || input.trim().length < 3}
          >
            <ArrowUp size={20} aria-hidden="true" />
          </button>
        </form>
      </div>
    </div>
  );
}
