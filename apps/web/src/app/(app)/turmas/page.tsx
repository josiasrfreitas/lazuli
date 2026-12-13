import copyPt from "../../../i18n/pt";
import type { Metadata } from "next";
import type { ReactNode } from "react";

import { ClassesPage, type InitialClassesData } from "~/features/classes/classes-page";
import { classListQueryInput } from "~/features/classes/class-list-model";
import { requireRole } from "~/lib/require-role";
import { createPageCaller } from "~/lib/page-caller";
import { redirect } from "next/navigation";
import { formationUrl } from "~/features/class-organization/links";

export const metadata: Metadata = { title: copyPt.classes };

export default async function TurmasRoute({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<ReactNode> {
  const identity = await requireRole(["ADMIN", "SYSTEM_ADMIN"]);
  const params = await searchParams;
  if (params.secao === "organizacao") redirect(formationUrl(params));
  if (Object.keys(params).length > 0) return <ClassesPage />;

  const caller = await createPageCaller(identity.email);
  const [list, options] = await Promise.all([
    caller.classes
      .list(
        classListQueryInput({
          busca: "",
          tipo: null,
          formato: null,
          professor: null,
          estagio: null,
          semestre: null,
          estado: null,
          pagina: 1,
        }),
      )
      .then(
        (data) => ({ data, updatedAt: Date.now() }),
        (): undefined => undefined,
      ),
    caller.classes.formOptions().then(
      (data) => ({ data, updatedAt: Date.now() }),
      (): undefined => undefined,
    ),
  ]);
  const initial: InitialClassesData = {
    ...(list ? { list } : {}),
    ...(options ? { options } : {}),
  };
  return <ClassesPage initial={initial} />;
}
