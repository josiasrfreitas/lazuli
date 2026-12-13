import copyPt from "../../../../i18n/pt";
import type { JSX as ReactJSX } from "react";
import type { Metadata } from "next";
import { AppointmentDetailPage } from "~/features/appointments/detail";
import { requirePageAccess } from "~/lib/require-access";
export const metadata: Metadata = { title: copyPt.educationalAssistance };
export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<ReactJSX.Element> {
  await requirePageAccess("/atendimentos/[id]");
  const { id } = await params;
  return <AppointmentDetailPage id={id} />;
}
