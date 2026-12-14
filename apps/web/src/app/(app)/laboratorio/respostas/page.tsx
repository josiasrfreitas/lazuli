import type { ReactElement } from "react";
import { AnswerLab } from "~/features/agent-answer/lab";
import { requirePageAccess } from "~/lib/require-access";

export const metadata = { title: "Formas de resposta" };
export default async function AnswerLabRoute(): Promise<ReactElement> {
  await requirePageAccess("/laboratorio/respostas");
  return <AnswerLab />;
}
