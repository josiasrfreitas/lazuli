import copyPt from "../../../i18n/pt";
import type { Metadata } from "next";
import type { ReactElement } from "react";
import { PlanningPage } from "~/features/stage-planning/planning-page";
import { requirePageAccess } from "~/lib/require-access";
export const metadata: Metadata = { title: copyPt.planning };
export default async function PlanejamentoRoute(): Promise<ReactElement> {
  await requirePageAccess("/planejamento");
  return <PlanningPage />;
}
