import copyPt from "../../../../i18n/pt";
import type { Metadata } from "next";
import type { ReactElement } from "react";

import { InicioPage } from "~/features/inicio/inicio-page";
import { toDateOnlySaoPaulo } from "~/lib/format";
import { requirePageAccess } from "~/lib/require-access";

export const metadata: Metadata = { title: copyPt.inicioLabTitle };

const todayLabel = new Intl.DateTimeFormat("pt-BR", {
  weekday: "long",
  day: "numeric",
  month: "long",
  timeZone: "America/Sao_Paulo",
});

/**
 * The real Início (issue #365, composition A) before it replaces `/`: outside the navigation,
 * reached by URL, SYSTEM_ADMIN only. Flipping `/` is a separate decision of the owner.
 */
export default async function InicioRealRoute(): Promise<ReactElement> {
  const identity = await requirePageAccess("/laboratorio/inicio-real");
  const now = new Date();
  return (
    <InicioPage
      name={identity.name}
      personId={identity.id}
      role={identity.role}
      today={toDateOnlySaoPaulo(now)}
      todayLabel={todayLabel.format(now)}
    />
  );
}
