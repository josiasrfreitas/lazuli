import type { Metadata } from "next";
import type { ReactElement } from "react";

import copyPt from "../../../../../../i18n/pt";
import { RoomPage } from "~/features/renewal-central/room-page";
import { requirePageAccess } from "~/lib/require-access";

export const metadata: Metadata = { title: copyPt.renewalRoomTitle };
export default async function Page({
  params,
}: {
  params: Promise<{ planId: string }>;
}): Promise<ReactElement> {
  await requirePageAccess("/turmas/rematricula/turma/[planId]");
  const { planId } = await params;
  return <RoomPage id={planId} />;
}
