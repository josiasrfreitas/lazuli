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
 * Lápis over recorded, invented answers, to build and review the screen. It exists in development
 * only: in production nobody reaches the new screen until it is switched on per person.
 */
export default async function AssistantLabRoute(): Promise<ReactElement> {
  if (!loadAssistantLab) notFound();
  const identity = await requirePageAccess("/laboratorio/assistente");
  const { AssistantLab } = await loadAssistantLab();
  const now = new Date();
  return (
    <AssistantLab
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
