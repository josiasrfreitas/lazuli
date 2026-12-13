import copyPt from "../../../i18n/pt";
import type { Metadata } from "next";
import type { ReactElement } from "react";

import { DesignSystemPage } from "~/features/design-system/design-system-page";
import { requirePageAccess } from "~/lib/require-access";

export const metadata: Metadata = { title: copyPt.designSystem };

/**
 * Reference page for the Pedra design system. Deliberately outside the navigation, the command
 * palette and the breadcrumb: it is reached by URL only. Static sample data, no API calls.
 */
export default async function DesignSystemRoute(): Promise<ReactElement> {
  await requirePageAccess("/design-system");
  return <DesignSystemPage />;
}
