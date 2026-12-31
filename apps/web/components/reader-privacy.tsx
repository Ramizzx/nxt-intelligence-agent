"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { z } from "zod";
import { clearDeviceReader, exportDeviceReader } from "@/lib/reader";

const accountStatus = z.object({ deletion_available: z.boolean(), pending: z.boolean() });

function download(data: unknown, name: string) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function ReaderPrivacy() {
  const [account, setAccount] = useState<z.infer<typeof accountStatus> | "sign-in" | null>(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const wipe = useRef<HTMLDialogElement>(null);
  const deletion = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/ask/account", { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (response.status === 401) setAccount("sign-in");
        else if (response.ok) setAccount(accountStatus.parse(await response.json()));
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  async function exportAccount() {
    setBusy(true);
    try {
      const response = await fetch("/api/ask/account/export", { cache: "no-store" });
      if (!response.ok) throw new Error();
      download(await response.json(), "nxt-account-export.json");
      setNotice("Account export downloaded.");
    } catch {
      setNotice("Couldn’t export your account. Check your session and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function eraseAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    if (fields.get("confirmation") !== "DELETE") {
      setNotice("Type DELETE to confirm.");
      return;
    }
    setBusy(true);
    setNotice("");
    try {
      const response = await fetch("/api/ask/account", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: fields.get("email"), password: fields.get("password") }),
      });
      if (!response.ok) {
        setNotice(
          response.status === 401 || response.status === 403
            ? "Verify the email and password for this signed-in account."
            : "Deletion couldn’t finish. Open Settings and retry if your account is still signed in.",
        );
        return;
      }
      form.reset();
      deletion.current?.close();
      setAccount("sign-in");
      setNotice("Your NXT account was deleted.");
      if (typeof BroadcastChannel !== "undefined") {
        const channel = new BroadcastChannel("nxt-ask-account");
        channel.postMessage("session-changed");
        channel.close();
      }
    } catch {
      setNotice("Couldn’t reach NXT. Check your session before retrying.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="reader-card" aria-labelledby="privacy-heading">
      <h2 id="privacy-heading">Privacy and data</h2>
      <p>
        Briefing preferences and reading activity are stored on this device. Ask history and
        explicitly synced bookmarks belong to your signed-in account.
      </p>
      <div className="reader-actions">
        <button
          type="button"
          className="button secondary"
          onClick={() => {
            download(exportDeviceReader(), "nxt-device-export.json");
            setNotice("Device export downloaded.");
          }}
        >
          Export device data
        </button>
        <button
          type="button"
          className="button secondary"
          onClick={() => wipe.current?.showModal()}
        >
          Clear device data
        </button>
        {account === "sign-in" && (
          <Link className="text-link" href="/ask">
            Sign in to manage your account
          </Link>
        )}
        {account && account !== "sign-in" && (
          <>
            <button
              type="button"
              className="button secondary"
              disabled={busy}
              onClick={() => void exportAccount()}
            >
              Export account data
            </button>
            {account.deletion_available && (
              <button
                type="button"
                className="button secondary"
                disabled={busy}
                onClick={() => {
                  setNotice("");
                  deletion.current?.showModal();
                }}
              >
                {account.pending ? "Retry account deletion" : "Delete account"}
              </button>
            )}
          </>
        )}
      </div>
      {notice && <p role="status">{notice}</p>}
      <dialog className="modal" ref={wipe} aria-labelledby="clear-device-title">
        <h2 id="clear-device-title">Clear NXT data on this device?</h2>
        <p>
          This removes your preferences, reading progress, local saves, follows, and demo chat
          history in this tab.
        </p>
        <div className="reader-actions">
          <button className="button secondary" type="button" onClick={() => wipe.current?.close()}>
            Cancel
          </button>
          <button
            className="button primary"
            type="button"
            onClick={() => {
              clearDeviceReader();
              wipe.current?.close();
              setNotice("Device data cleared.");
            }}
          >
            Clear data
          </button>
        </div>
      </dialog>
      <dialog className="modal reader-setup" ref={deletion} aria-labelledby="delete-account-title">
        <h2 id="delete-account-title">Permanently delete your NXT account?</h2>
        <p>
          This deletes your account, Ask conversations, and synced bookmarks. Re-enter your
          credentials to confirm.
        </p>
        <form onSubmit={(event) => void eraseAccount(event)}>
          <label>
            Account email{" "}
            <input type="email" name="email" autoComplete="username" required maxLength={254} />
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
          <label>
            Type DELETE <input name="confirmation" autoComplete="off" required maxLength={6} />
          </label>
          {notice && <p role="status">{notice}</p>}
          <div className="reader-actions">
            <button
              className="button secondary"
              type="button"
              disabled={busy}
              onClick={() => deletion.current?.close()}
            >
              Cancel
            </button>
            <button className="button primary" type="submit" disabled={busy}>
              Permanently delete account
            </button>
          </div>
        </form>
      </dialog>
    </section>
  );
}
