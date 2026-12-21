import { PageHeading } from "@nxt/ui";
import { IntelligenceDashboard } from "@/components/intelligence-dashboard";
import { webEnv } from "@/lib/env";

export const metadata = { title: "Intelligence workflow", robots: { index: false, follow: false } };

export default function IntelligencePage() {
  return (
    <>
      <PageHeading title="Intelligence workflow">
        Inspect how collected evidence becomes a verified story draft.
      </PageHeading>
      <IntelligenceDashboard connected={webEnv().NXT_WEB_SOURCE === "api"} />
    </>
  );
}
