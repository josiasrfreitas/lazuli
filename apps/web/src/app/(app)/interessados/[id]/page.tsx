import type { Metadata } from "next";
import type { ReactElement } from "react";
import { CandidatePage } from "~/features/admissions/candidate-page";
import { requirePageAccess } from "~/lib/require-access";
export const metadata: Metadata = { title: "Lead" };
export default async function CandidateRoute({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<ReactElement> {
  await requirePageAccess("/interessados/[id]");
  const { id } = await params;
  return <CandidatePage id={id} />;
}
