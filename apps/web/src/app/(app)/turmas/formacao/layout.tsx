import type { ReactElement, ReactNode } from "react";

import { CentralMemory } from "~/features/renewal-central/memory";

/** Shared by the three levels, so going back finds the list where it was. */
export default function Layout({ children }: { children: ReactNode }): ReactElement {
  return <CentralMemory>{children}</CentralMemory>;
}
