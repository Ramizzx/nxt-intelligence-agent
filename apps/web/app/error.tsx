"use client";

import { TriangleAlert } from "lucide-react";
import { EmptyState } from "@nxt/ui";

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <div className="status-page">
      <h1>Couldn’t load this page</h1>
      <EmptyState icon={<TriangleAlert size={26} />} title="The edition is temporarily unavailable">
        <p>Try again to reconnect.</p>
        <button className="button primary" type="button" onClick={reset}>
          Try again
        </button>
      </EmptyState>
    </div>
  );
}
