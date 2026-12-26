"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { ArrowRight, ArrowUp, ArrowUpRight, BookOpen, History, Plus, Sparkles } from "lucide-react";
import { PageHeading } from "@nxt/ui";
import {
  askHistorySchema,
  askThreadSchema,
  askTurnSchema,
  type AskBlock,
  type AskHistory,
  type AskResponse,
  type Catalog,
  type Story,
} from "@nxt/schemas";
import { z } from "zod";
import { readAskStream } from "@/lib/ask-stream";
import { useReader } from "@/lib/reader";
import { formatDate, type Locale } from "@/lib/reading";
import { EditionBadge } from "./today";

type Turn = { id: string; question: string; reply?: AskResponse; pending?: AskBlock[] };
type Archive = { id: string; title: string; turns: Turn[]; updated_at: string };
const demoKey = "nxt-ask-demo-history-v1";
const demoArchive = z.array(askThreadSchema.omit({ version: true })).max(12);
const titles = { facts: "Verified facts", analysis: "Analysis", uncertainty: "Uncertainty" };
const questions = [
  "What happened in AI today?",
  "What are the most important models released this month?",
  "Compare GPT-5 and GPT-5 mini.",
  "Catch me up on the last 14 days.",
  "What technologies should an AI engineer learn?",
  "What AI tools could help my startup?",
];

function readArchive(): Archive[] {
  try {
    return demoArchive.parse(JSON.parse(sessionStorage.getItem(demoKey) ?? "[]"));
  } catch {
    return [];
  }
}

function AnswerView({ turn, locale }: { turn: Turn; locale: Locale }) {
  const reply = turn.reply;
  const blocks = reply?.blocks.length
    ? reply.blocks
    : reply
      ? [{ kind: "facts" as const, text: reply.answer, citations: [] }]
      : (turn.pending ?? []);
  if (!blocks.length) return null;
  return (
    <div className="assistant-message ask-answer">
      <span className="answer-label">
        <Sparkles size={16} aria-hidden="true" /> NXT.
      </span>
      {blocks.map((block, index) => (
        <div key={index} className="ask-answer-block">
          <p className="ask-answer-kind">{titles[block.kind]}</p>
          <p>
            {block.text}
            {reply && block.citations.length > 0 && (
              <span className="ask-references">
                {block.citations.map((number) => (
                  <a
                    key={number}
                    href={`#source-${turn.id}-${number}`}
                    aria-label={`Source ${number}`}
                  >
                    [{number}]
                  </a>
                ))}
              </span>
            )}
          </p>
        </div>
      ))}
      {reply && reply.citations.length > 0 && (
        <details className="ask-source-panel" open>
          <summary>
            <BookOpen size={15} aria-hidden="true" /> Sources ({reply.citations.length})
          </summary>
          <ol className="citations" aria-label="Cited sources">
            {reply.citations.map((citation, index) => (
              <li key={`${citation.url}:${index}`} id={`source-${turn.id}-${index + 1}`}>
                <div>
                  <a href={citation.url} target="_blank" rel="noreferrer">
                    {citation.publisher} · {citation.title}{" "}
                    <ArrowUpRight size={14} aria-hidden="true" />
                  </a>
                  {(citation.source_date || citation.story_date || citation.origin) && (
                    <small className="ask-source-date">
                      {citation.source_date ? (
                        <>
                          Published{" "}
                          <time dateTime={citation.source_date}>
                            {formatDate(citation.source_date, locale)}
                          </time>
                        </>
                      ) : citation.story_date ? (
                        <>
                          Story dated{" "}
                          <time dateTime={citation.story_date}>
                            {formatDate(citation.story_date, locale)}
                          </time>
                        </>
                      ) : null}
                      {citation.origin && <span>{citation.origin.replaceAll("_", " ")}</span>}
                    </small>
                  )}
                </div>
              </li>
            ))}
          </ol>
        </details>
      )}
      {reply && (
        <div className="ask-related">
          {Array.from(new Set(reply.citations.flatMap(({ story_slug }) => story_slug ?? []))).map(
            (slug, index) => (
              <Link className="text-link" key={slug} href={`/story/${slug}`}>
                {index === 0 ? "Read the story" : `Story ${index + 1}`}{" "}
                <ArrowRight size={15} aria-hidden="true" />
              </Link>
            ),
          )}
          {reply.model_ids.length > 0 && (
            <Link
              className="text-link"
              href={
                reply.model_ids.length === 2
                  ? `/radar?left=${reply.model_ids[0]}&right=${reply.model_ids[1]}`
                  : `/radar/${reply.model_ids[0]}`
              }
            >
              Open in AI Radar <ArrowRight size={15} aria-hidden="true" />
            </Link>
          )}
        </div>
      )}
    </div>
  );
}

function SignIn({ onSignedIn }: { onSignedIn: () => Promise<void> }) {
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setNotice("");
    const fields = new FormData(event.currentTarget);
    try {
      const response = await fetch("/api/ask/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: fields.get("email"), password: fields.get("password") }),
      });
      if (!response.ok) {
        const result: { message?: string } = await response.json();
        setNotice(result.message ?? "Sign-in is unavailable.");
        return;
      }
      await onSignedIn();
    } catch {
      setNotice("Sign-in is temporarily unavailable.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="ask-panel ask-sign-in" aria-labelledby="ask-sign-in">
      <h2 id="ask-sign-in">Sign in to Ask NXT</h2>
      <p>Use your NXT account to ask questions and access your conversations.</p>
      <form onSubmit={(event) => void submit(event)}>
        <label>
          Email <input type="email" name="email" autoComplete="username" required maxLength={254} />
        </label>
        <label>
          Password{" "}
          <input
            type="password"
            name="password"
            autoComplete="current-password"
            required
            maxLength={256}
          />
        </label>
        <button type="submit" className="button primary" disabled={busy}>
          {busy ? "Signing in…" : "Sign in"}
        </button>
      </form>
      {notice && <p role="alert">{notice}</p>}
    </section>
  );
}

export function AskView({ catalog, story }: { catalog: Catalog; story: Story | null }) {
  const reader = useReader();
  const demo = catalog.mode === "demo";
  const [input, setInput] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [working, setWorking] = useState(false);
  const [progress, setProgress] = useState("");
  const [history, setHistory] = useState<AskHistory | null>(null);
  const [archive, setArchive] = useState<Archive[]>([]);
  const [thread, setThread] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const pending = useRef<AbortController | null>(null);
  const accountChanges = useRef<BroadcastChannel | null>(null);
  const accountEpoch = useRef(0);
  const field = useRef<HTMLTextAreaElement>(null);
  const deletion = useRef<HTMLDialogElement>(null);
  const last = turns.at(-1);
  const context = [...turns].reverse().find((turn) => turn.reply?.status === "answered")?.reply;
  const suggestions = story
    ? ["What happened in this story?", "How does it work?", "What are its limitations?"]
    : demo
      ? ["Can gpt-oss run on a laptop?", ...questions]
      : questions;
  const historyItems = demo ? archive : (history?.conversations ?? []);

  const resetComposer = useCallback(() => {
    pending.current?.abort();
    pending.current = null;
    setTurns([]);
    setThread(null);
    setError("");
    setBusy(false);
    setInput("");
    setProgress("");
  }, []);

  const loadHistory = useCallback(
    async (signal?: AbortSignal) => {
      const epoch = accountEpoch.current;
      const response = await fetch("/api/ask/history", { cache: "no-store", signal });
      if (signal?.aborted || epoch !== accountEpoch.current) return;
      if (response.status === 401) {
        resetComposer();
        setHistory({ mode: "live", conversations: [] });
        return;
      }
      if (!response.ok) throw new Error("Conversation history is unavailable.");
      const data = askHistorySchema.parse(await response.json());
      if (!signal?.aborted && epoch === accountEpoch.current) setHistory(data);
    },
    [resetComposer],
  );

  useEffect(() => {
    const controller = new AbortController();
    queueMicrotask(() => {
      if (controller.signal.aborted) return;
      if (demo) setArchive(readArchive());
      else
        void loadHistory(controller.signal).catch(() => {
          if (!controller.signal.aborted) {
            setHistory({ mode: "live", conversations: [] });
            setNotice("Conversation history is temporarily unavailable.");
          }
        });
    });
    const channel =
      !demo && typeof BroadcastChannel !== "undefined"
        ? new BroadcastChannel("nxt-ask-account")
        : null;
    accountChanges.current = channel;
    if (channel)
      channel.onmessage = () => {
        accountEpoch.current += 1;
        resetComposer();
        setHistory(null);
        void loadHistory(controller.signal).catch(() => {
          if (!controller.signal.aborted) setHistory({ mode: "live", conversations: [] });
        });
      };
    return () => {
      controller.abort();
      channel?.close();
      accountChanges.current = null;
      pending.current?.abort();
    };
  }, [demo, loadHistory, resetComposer]);

  function saveDemo(id: string, completed: Turn[]) {
    const next: Archive[] = [
      {
        id,
        title: completed[0].question.slice(0, 100),
        turns: completed.slice(-24),
        updated_at: new Date().toISOString(),
      },
      ...readArchive().filter((item) => item.id !== id),
    ].slice(0, 12);
    try {
      sessionStorage.setItem(demoKey, JSON.stringify(next));
    } catch {
      /* In-memory history remains available. */
    }
    setArchive(next);
  }

  async function send(question: string, retry = false) {
    if (pending.current || working || question.trim().length < 3) return;
    const id = retry && last ? last.id : crypto.randomUUID();
    const turn = { id, question };
    const previous = retry ? turns.slice(0, -1) : turns;
    const controller = new AbortController();
    pending.current = controller;
    setTurns([...previous, turn]);
    setError("");
    setBusy(true);
    setProgress("Checking verified sources…");
    setInput("");
    try {
      const response = await fetch("/api/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/x-ndjson" },
        body: JSON.stringify({
          question,
          mode: reader.mode,
          turn_id: id,
          conversation_id: demo ? null : thread,
          context_slug: demo
            ? (context?.matched_story ?? story?.slug)
            : thread
              ? undefined
              : story?.slug,
          context_models: demo ? context?.model_ids.slice(0, 2) : undefined,
        }),
        signal: controller.signal,
      });
      if (response.status === 401 && !demo) {
        resetComposer();
        setHistory({ mode: "live", conversations: [] });
        setNotice("Your session expired. Sign in to return to your conversation.");
        return;
      }
      if (!response.ok) throw new Error("Answer unavailable");
      const blocks: AskBlock[] = [];
      const reply = await readAskStream(
        response,
        (block) => {
          if (pending.current !== controller) return;
          blocks.push(block);
          setTurns([...previous, { ...turn, pending: [...blocks] }]);
        },
        setProgress,
      );
      if (pending.current !== controller) return;
      const completed = [
        ...previous.filter((item) => item.reply),
        askTurnSchema.parse({ ...turn, reply }),
      ];
      setTurns(completed);
      setThread(reply.conversation_id ?? thread ?? id);
      if (demo) saveDemo(thread ?? id, completed);
      else
        void loadHistory(controller.signal).catch(() =>
          setNotice("Conversation history is temporarily unavailable."),
        );
    } catch {
      if (!controller.signal.aborted) {
        setTurns([...previous, turn]);
        setError("The answer couldn’t load. You can retry your question.");
      }
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        setBusy(false);
        setProgress("");
      }
    }
  }

  async function openThread(id: string) {
    if (busy || working || id === thread) return;
    setWorking(true);
    setError("");
    const epoch = accountEpoch.current;
    try {
      if (demo) {
        const selected = archive.find((item) => item.id === id);
        if (selected) {
          setThread(id);
          setTurns(selected.turns);
        }
      } else {
        const response = await fetch(`/api/ask/history/${id}`, { cache: "no-store" });
        if (!response.ok) throw new Error();
        const selected = askThreadSchema.parse(await response.json());
        if (epoch !== accountEpoch.current) return;
        setThread(selected.id);
        setTurns(selected.turns);
      }
      setInput("");
      field.current?.focus();
    } catch {
      setNotice("That conversation is unavailable.");
    } finally {
      setWorking(false);
    }
  }

  async function deleteThread() {
    if (!deleteTarget) return;
    const id = deleteTarget;
    setDeleteTarget(null);
    deletion.current?.close();
    setWorking(true);
    try {
      if (demo) {
        const next = archive.filter((item) => item.id !== id);
        try {
          sessionStorage.setItem(demoKey, JSON.stringify(next));
        } catch {
          /* In-memory history remains available. */
        }
        setArchive(next);
      } else {
        const response = await fetch(`/api/ask/history/${id}`, { method: "DELETE" });
        if (!response.ok) throw new Error();
        await loadHistory();
      }
      if (thread === id) resetComposer();
      setNotice("Conversation deleted.");
    } catch {
      setNotice("Couldn’t delete the conversation.");
    } finally {
      setWorking(false);
    }
  }

  async function syncBookmarks() {
    setWorking(true);
    try {
      const response = await fetch("/api/ask/bookmarks", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slugs: reader.bookmarks.slice(0, 500) }),
      });
      if (!response.ok) throw new Error();
      const result = z.object({ synced: z.number().int() }).parse(await response.json());
      setNotice(`Synced ${result.synced} bookmarks to this account.`);
    } catch {
      setNotice("Couldn’t sync your bookmarks.");
    } finally {
      setWorking(false);
    }
  }

  async function signOut() {
    setWorking(true);
    try {
      const response = await fetch("/api/ask/session", { method: "DELETE" });
      if (!response.ok) throw new Error();
      resetComposer();
      accountEpoch.current += 1;
      accountChanges.current?.postMessage("session-changed");
      setHistory({ mode: "live", conversations: [] });
      setNotice("Signed out.");
    } catch {
      setNotice("Couldn’t sign out. Try again.");
    } finally {
      setWorking(false);
    }
  }

  return (
    <div className="ask-page">
      <PageHeading title="Ask NXT" eyebrow={<EditionBadge mode={catalog.mode} />}>
        Ask about verified stories, model releases, and research.
      </PageHeading>
      {notice && (
        <p className="ask-notice" role="status">
          {notice}
        </p>
      )}
      {!demo && !history ? (
        <p role="status">Loading your conversations…</p>
      ) : !demo && !history?.account ? (
        <SignIn
          onSignedIn={async () => {
            accountEpoch.current += 1;
            accountChanges.current?.postMessage("session-changed");
            await loadHistory();
          }}
        />
      ) : (
        <div className="ask-workspace">
          <aside className="ask-history" aria-label="Conversation history">
            <div className="ask-history-header">
              <History size={18} aria-hidden="true" />
              <h2>History</h2>
            </div>
            <button
              type="button"
              className="button secondary"
              aria-label="Start new conversation"
              disabled={working}
              onClick={() => {
                resetComposer();
                field.current?.focus();
              }}
            >
              <Plus size={17} aria-hidden="true" /> New conversation
            </button>
            {historyItems.length ? (
              <ul className="ask-thread-list">
                {historyItems.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      aria-current={thread === item.id ? "true" : undefined}
                      disabled={busy || working}
                      onClick={() => void openThread(item.id)}
                    >
                      {item.title}
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="ask-history-empty">Your conversations will appear here.</p>
            )}
            {demo ? (
              <p className="ask-history-empty">Demo history stays in this tab.</p>
            ) : (
              <div className="ask-account-actions">
                <button
                  type="button"
                  className="button secondary"
                  disabled={busy || working}
                  onClick={() => void syncBookmarks()}
                  title="Replace this account’s Ask bookmark index with device bookmarks."
                >
                  Sync device bookmarks
                </button>
                <button
                  type="button"
                  className="button secondary"
                  disabled={busy || working}
                  onClick={() => void signOut()}
                >
                  Sign out
                </button>
              </div>
            )}
          </aside>
          <section className="ask-panel" aria-labelledby="conversation-heading">
            <div className="ask-panel-heading">
              <span className="ask-mark">
                <Sparkles size={22} aria-hidden="true" />
              </span>
              <div>
                <h2 id="conversation-heading">Conversation</h2>
                <p>
                  {story
                    ? story.title
                    : demo
                      ? `Demo edition · ${formatDate(catalog.date, reader.locale, true)}`
                      : "Grounded in verified intelligence"}
                </p>
              </div>
              {thread && (
                <button
                  type="button"
                  className="button secondary"
                  disabled={busy || working}
                  onClick={() => {
                    setDeleteTarget(thread);
                    deletion.current?.showModal();
                  }}
                >
                  Delete chat
                </button>
              )}
            </div>
            {!turns.length && (
              <div className="ask-suggestions">
                <h3>Start with a question</h3>
                {suggestions.map((question) => (
                  <button type="button" key={question} onClick={() => void send(question)}>
                    {question} <ArrowRight size={16} aria-hidden="true" />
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
              {turns.map((turn) => (
                <div key={turn.id} className="chat-turn">
                  <div className="user-message">
                    <span className="sr-only">You: </span>
                    {turn.question}
                  </div>
                  <AnswerView turn={turn} locale={reader.locale} />
                </div>
              ))}
            </div>
            {busy && (
              <p className="assistant-message ask-progress" role="status">
                {progress}
              </p>
            )}
            {error && (
              <div className="ask-error" role="alert">
                <p>{error}</p>
                <button
                  className="button secondary"
                  type="button"
                  onClick={() => void send(last?.question ?? "", true)}
                >
                  Try again
                </button>
              </div>
            )}
            {!busy && !!last?.reply?.follow_ups.length && (
              <div className="ask-suggestions ask-follow-ups">
                <h3>Follow-up questions</h3>
                {last.reply.follow_ups.map((question) => (
                  <button type="button" key={question} onClick={() => void send(question)}>
                    {question} <ArrowRight size={16} aria-hidden="true" />
                  </button>
                ))}
              </div>
            )}
            <form
              className="ask-form"
              onSubmit={(event) => {
                event.preventDefault();
                void send(input.trim());
              }}
            >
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
                disabled={busy || working || input.trim().length < 3}
              >
                <ArrowUp size={20} aria-hidden="true" />
              </button>
            </form>
          </section>
        </div>
      )}
      <dialog className="modal" ref={deletion} aria-labelledby="delete-ask-title">
        <h2 id="delete-ask-title">Delete this conversation?</h2>
        <div className="ask-account-actions">
          <button
            type="button"
            className="button secondary"
            onClick={() => deletion.current?.close()}
          >
            Cancel
          </button>
          <button type="button" className="button primary" onClick={() => void deleteThread()}>
            Delete conversation
          </button>
        </div>
      </dialog>
    </div>
  );
}
