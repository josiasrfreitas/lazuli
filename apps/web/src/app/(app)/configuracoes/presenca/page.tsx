import copyPt from "../../../../i18n/pt";
import type { Metadata } from "next";
import type { ReactElement } from "react";
import { redirect } from "next/navigation";
import { requirePageAccess } from "~/lib/require-access";
export const metadata: Metadata = { title: copyPt.schoolAreaForAttendance };
export default async function Page(): Promise<ReactElement> {
  await requirePageAccess("/configuracoes/presenca");
  redirect("/ajustes?secao=localizacao");
}
