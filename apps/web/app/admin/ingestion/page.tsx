import { PageHeading } from "@nxt/ui";
import { IngestionDashboard } from "@/components/ingestion-dashboard";
import { webEnv } from "@/lib/env";

export const metadata = { title: "Ingestion dashboard", robots: { index: false, follow: false } };

export default function IngestionPage() {
  return (
    <>
      <PageHeading title="Ingestion dashboard">
        Monitor publisher health, processing jobs, and ingestion runs.
      </PageHeading>
      <IngestionDashboard connected={webEnv().NXT_WEB_SOURCE === "api"} />
    </>
  );
}
