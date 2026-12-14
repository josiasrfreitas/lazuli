import copyPt from "../../../../i18n/pt";
import type { Metadata } from "next";
import { Suspense, type ReactElement } from "react";

import { InicioAlternativesLab } from "~/features/inicio-alternativas/lab";
import { realConversation } from "~/features/inicio-alternativas/real-answers";
import { toDateOnlySaoPaulo } from "~/lib/format";
import { requirePageAccess } from "~/lib/require-access";

export const metadata: Metadata = { title: copyPt.inicioAltLabTitle };

const todayLabel = new Intl.DateTimeFormat("pt-BR", {
  weekday: "long",
  day: "numeric",
  month: "long",
  timeZone: "America/Sao_Paulo",
});

/**
 * Laboratory of the Início's alternatives (issue #365): for people without chat or without
 * financial data, three compositions over the real page's building blocks, switchable in place.
 * Outside the navigation, reached by URL, SYSTEM_ADMIN only. The real answers are read on the
 * server through the chat's catalog path and validated by its block validator, without a model.
 */
export default async function InicioAlternativesRoute(): Promise<ReactElement> {
  const identity = await requirePageAccess("/laboratorio/inicio-alternativas");
  const now = new Date();
  const realMessages = await realConversation(identity.email);
  return (
    <Suspense>
      <InicioAlternativesLab
        person={{
          personId: identity.id,
          name: identity.name,
          role: identity.role,
          today: toDateOnlySaoPaulo(now),
          todayLabel: todayLabel.format(now),
        }}
        realMessages={realMessages}
      />
    </Suspense>
  );
}
