import type { ReactElement } from "react";
import { notFound } from "next/navigation";
import { workshopEnabled } from "~/features/students/follow-up-workshop/config";
import { StudentRecordWorkshop } from "./workshop";

export const metadata = { title: "Workshop · Ficha do aluno" };

export default function Page(): ReactElement {
  if (!workshopEnabled) notFound();
  return <StudentRecordWorkshop />;
}
