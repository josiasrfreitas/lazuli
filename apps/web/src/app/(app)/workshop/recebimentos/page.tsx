import type { ReactElement } from "react";
import { notFound } from "next/navigation";
import { workshopEnabled } from "~/features/students/follow-up-workshop/config";
import { ReceiptsWorkshop } from "./workshop";

export const metadata = { title: "Workshop · Recebimentos" };

export default function Page(): ReactElement {
  if (!workshopEnabled) notFound();
  return <ReceiptsWorkshop />;
}
