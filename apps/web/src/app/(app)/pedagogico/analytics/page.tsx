import { PedagogicalAnalytics } from "~/features/pedagogical-analytics/page";
import { requirePageAccess } from "~/lib/require-access";
import type { ReactElement } from "react";

export default async function Page(): Promise<ReactElement> {
  await requirePageAccess("/pedagogico/analytics");
  return <PedagogicalAnalytics />;
}
