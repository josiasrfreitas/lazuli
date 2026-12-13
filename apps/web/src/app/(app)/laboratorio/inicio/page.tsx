import type { Metadata } from "next";
import { Suspense, type ReactElement } from "react";

import { InicioWorkshop } from "~/features/inicio-workshop/workshop";
import { requirePageAccess } from "~/lib/require-access";

export const metadata: Metadata = { title: "Oficina do Início" };

/**
 * Workshop of the Início and Analytics directions (issue #365): three alternatives with fictional
 * data, for the owner to choose from. Outside the navigation, reached by URL, SYSTEM_ADMIN only.
 */
export default async function InicioWorkshopRoute(): Promise<ReactElement> {
  await requirePageAccess("/laboratorio/inicio");
  return (
    <Suspense>
      <InicioWorkshop />
    </Suspense>
  );
}
