import Link from "next/link";
import { BookOpen } from "lucide-react";
import { EmptyState } from "@nxt/ui";

export default function NotFound() {
  return (
    <div className="status-page">
      <h1>Page unavailable</h1>
      <EmptyState icon={<BookOpen size={26} />} title="We couldn’t find that page">
        <p>The story may have moved or may be outside this edition.</p>
        <Link href="/explore" className="button primary">
          Explore stories
        </Link>
      </EmptyState>
    </div>
  );
}
