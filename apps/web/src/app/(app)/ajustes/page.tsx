import copyPt from "../../../i18n/pt";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import type { ReactElement } from "react";

import { settingsSectionsFor, settingsSwitchHref } from "~/features/settings/sections";
import { SettingsHome } from "~/features/settings/settings-home";
import { requirePageAccess } from "~/lib/require-access";

export const metadata: Metadata = { title: copyPt.settings };

export default async function AjustesRoute({
  searchParams,
}: {
  searchParams: Promise<{ secao?: string | string[]; parte?: string | string[] }>;
}): Promise<ReactElement> {
  const identity = await requirePageAccess("/ajustes");
  const elsewhere = settingsSwitchHref(await searchParams, identity);
  if (elsewhere) redirect(elsewhere);
  return <SettingsHome sections={settingsSectionsFor(identity.role)} />;
}
