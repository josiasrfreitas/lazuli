import { visibleSubjects } from "@lazuli/api";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { ReactElement } from "react";

import { loadAssistantLab } from "~/features/assistant/recorded/config";
import copyPt from "~/i18n/pt";
import { toDateOnlySaoPaulo } from "~/lib/format";
import { requirePageAccess } from "~/lib/require-access";

export const metadata: Metadata = { title: copyPt.assistantLabTitle };

const todayLabel = new Intl.DateTimeFormat("pt-BR", {
  weekday: "long",
  day: "numeric",
  month: "long",
  timeZone: "America/Sao_Paulo",
});

/**
 * Development only. The default uses an offline model over the session’s school data.
 * Add ?demo for the original recorded answers.
 */
export default async function AssistantLabRoute(): Promise<ReactElement> {
  if (!loadAssistantLab) notFound();
  const identity = await requirePageAccess("/laboratorio/assistente");
  const { AssistantLab } = await loadAssistantLab();
  const now = new Date();
  return (
    <AssistantLab
      subjects={visibleSubjects(identity)}
      person={{
        personId: identity.id,
        name: identity.name,
        role: identity.role,
        today: toDateOnlySaoPaulo(now),
        todayLabel: todayLabel.format(now),
      }}
    />
  );
}
