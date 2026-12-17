import copyPt from "../../../i18n/pt";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import type { ReactElement } from "react";

import { settingsRoleSwitch, settingsSectionsFor } from "~/features/settings/sections";
import { SettingsHome } from "~/features/settings/settings-home";
import { requirePageAccess } from "~/lib/require-access";
import { experienceActivationHref } from "~/lib/staff-experience";

export const metadata: Metadata = { title: copyPt.settings };

export default async function AjustesRoute({
  searchParams,
}: {
  searchParams: Promise<{ secao?: string | string[] }>;
}): Promise<ReactElement> {
  const identity = await requirePageAccess("/ajustes");
  const { secao } = await searchParams;
  const requested = Array.isArray(secao) ? secao[0] : secao;
  const role = settingsRoleSwitch(requested, identity);
  if (role) redirect(experienceActivationHref(role, `/ajustes?secao=${requested}`));
  return <SettingsHome sections={settingsSectionsFor(identity.role)} />;
}
