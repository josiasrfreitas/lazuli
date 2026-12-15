import type { ReactElement } from "react";
import { notFound } from "next/navigation";
import { workshopEnabled } from "~/features/students/follow-up-workshop/config";
import { TeacherRecordWorkshop } from "./workshop";

export const metadata = { title: "Workshop · Página do docente" };

export default function Page(): ReactElement {
  if (!workshopEnabled) notFound();
  return <TeacherRecordWorkshop />;
}
