import copyPt from "../../../i18n/pt";
import type { Metadata } from "next";
import type { ReactElement } from "react";

import { SettingsHome } from "~/features/settings/settings-home";
import { requirePageAccess } from "~/lib/require-access";

export const metadata: Metadata = { title: copyPt.settings };

export default async function AjustesRoute(): Promise<ReactElement> {
  const identity = await requirePageAccess("/ajustes");
  return <SettingsHome systemAdmin={identity.role === "SYSTEM_ADMIN"} />;
}
