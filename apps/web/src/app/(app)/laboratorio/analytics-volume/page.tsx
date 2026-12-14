import copyPt from "../../../../i18n/pt";
import type { Metadata } from "next";
import { Suspense, type ReactElement } from "react";

import { VolumeLab } from "~/features/analytics/volume-lab";
import { requirePageAccess } from "~/lib/require-access";

export const metadata: Metadata = { title: copyPt.analyticsLabTitle };

/**
 * The Analytics cards drawn with synthetic data in the dense, sparse and loading/failed scenarios
 * (issue #365). Outside the navigation, reached by URL, SYSTEM_ADMIN only.
 */
export default async function AnalyticsVolumeRoute(): Promise<ReactElement> {
  await requirePageAccess("/laboratorio/analytics-volume");
  return (
    <Suspense>
      <VolumeLab />
    </Suspense>
  );
}
