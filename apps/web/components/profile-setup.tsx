"use client";

import { useRef } from "react";
import { categories, readingModes, type Category } from "@nxt/schemas";
import { companies, normalizeTopic, professions } from "@/lib/reader-profile";
import { toggleCompany, updateReader, useReader, type Preferences } from "@/lib/reader";

export function ReaderSetup({ label = "Set up your briefing" }: { label?: string }) {
  const reader = useReader();
  const dialog = useRef<HTMLDialogElement>(null);
  const form = useRef<HTMLFormElement>(null);
  return (
    <>
      <button
        type="button"
        className="button secondary"
        onClick={() => {
          form.current?.reset();
          dialog.current?.showModal();
        }}
      >
        {label}
      </button>
      <dialog className="modal reader-setup" ref={dialog} aria-label="Optional reader setup">
        <h2>Make NXT yours</h2>
        <p>Choose what you want to follow. Your answers stay on this device.</p>
        <form
          ref={form}
          onSubmit={(event) => {
            event.preventDefault();
            const values = new FormData(event.currentTarget);
            const topics = String(values.get("topics") ?? "")
              .split(",")
              .map((value) => value.trim().slice(0, 60))
              .filter((value) => normalizeTopic(value));
            const unique = new Map(topics.map((value) => [normalizeTopic(value), value]));
            updateReader({
              interests: values
                .getAll("interest")
                .filter((value): value is Category => categories.includes(value as Category)),
              preferredCategories: values
                .getAll("preferred")
                .filter((value): value is Category => categories.includes(value as Category)),
              profession: values.get("profession") as Preferences["profession"],
              mode: values.get("mode") as Preferences["mode"],
              duration: Number(values.get("duration")) as Preferences["duration"],
              locale: values.get("locale") as Preferences["locale"],
              followedCompanies: values
                .getAll("company")
                .filter((value): value is (typeof companies)[number] =>
                  companies.includes(value as (typeof companies)[number]),
                ),
              followedTopics: [...unique.values()].slice(0, 12),
            });
            dialog.current?.close();
          }}
        >
          <fieldset>
            <legend>Interests</legend>
            <div className="reader-choices">
              {categories.map((value) => (
                <label key={value}>
                  <input
                    name="interest"
                    type="checkbox"
                    value={value}
                    defaultChecked={reader.interests.includes(value)}
                  />{" "}
                  {value}
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend>Preferred categories</legend>
            <div className="reader-choices">
              {categories.map((value) => (
                <label key={value}>
                  <input
                    name="preferred"
                    type="checkbox"
                    value={value}
                    defaultChecked={reader.preferredCategories.includes(value)}
                  />{" "}
                  {value}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="reader-fields">
            <label>
              Profession{" "}
              <select name="profession" aria-label="Profession" defaultValue={reader.profession}>
                {professions.map(({ value, label }) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Reading level{" "}
              <select name="mode" aria-label="Reading level" defaultValue={reader.mode}>
                {readingModes.map((value) => (
                  <option key={value} value={value}>
                    {value[0].toUpperCase() + value.slice(1)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Daily reading time{" "}
              <select
                name="duration"
                aria-label="Daily reading time"
                defaultValue={reader.duration}
              >
                {[1, 5, 10].map((value) => (
                  <option key={value} value={value}>
                    {value} min
                  </option>
                ))}
              </select>
            </label>
            <label>
              Preferred language{" "}
              <select name="locale" aria-label="Preferred language" defaultValue={reader.locale}>
                <option value="en-US">English (United States)</option>
                <option value="en-GB">English (United Kingdom)</option>
              </select>
            </label>
          </div>
          <fieldset>
            <legend>Companies to follow</legend>
            <div className="reader-choices">
              {companies.map((value) => (
                <label key={value}>
                  <input
                    name="company"
                    type="checkbox"
                    value={value}
                    defaultChecked={reader.followedCompanies.includes(value)}
                  />{" "}
                  {value}
                </label>
              ))}
            </div>
          </fieldset>
          <label className="reader-topics">
            Technology topics to follow{" "}
            <input
              name="topics"
              maxLength={720}
              defaultValue={reader.followedTopics.join(", ")}
              placeholder="Embeddings, on-device AI"
            />
            <span className="field-help">Separate topics with commas. Choose up to 12.</span>
          </label>
          <div className="reader-actions">
            <button
              type="button"
              className="button secondary"
              onClick={() => dialog.current?.close()}
            >
              Cancel
            </button>
            <button type="submit" className="button primary">
              Save preferences
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}

export function FollowCompany({ name }: { name: string }) {
  const reader = useReader();
  const company = companies.find((item) => item === name);
  if (!company) return null;
  const following = reader.followedCompanies.includes(company);
  return (
    <button
      className="button secondary"
      type="button"
      aria-pressed={following}
      onClick={() => toggleCompany(company)}
    >
      {following ? `Unfollow ${name}` : `Follow ${name}`}
    </button>
  );
}
