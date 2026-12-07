import type { ReactElement, ReactNode } from "react";
import { AreaAttribute } from "~/components/app-shell/area-attribute";

/** Students check in under the same classroom palette their teacher works in. */
export default function Layout({ children }: { children: ReactNode }): ReactElement {
  return (
    <>
      <AreaAttribute area="teacher" />
      {children}
    </>
  );
}
