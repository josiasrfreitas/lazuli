import { redirect } from "next/navigation";

import { renewalUrl } from "~/features/class-formation/links";
import { requirePageAccess } from "~/lib/require-access";

/** Where the screen lived until it became the only class formation. */
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ caminho?: string[] }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<never> {
  await requirePageAccess("/turmas/rematricula/[[...caminho]]");
  const { caminho } = await params;
  redirect(renewalUrl(caminho ?? [], await searchParams));
}
