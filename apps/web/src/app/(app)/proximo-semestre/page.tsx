import { redirect } from "next/navigation";
import { requirePageAccess } from "~/lib/require-access";
import { formationUrl } from "~/features/class-organization/links";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<never> {
  await requirePageAccess("/proximo-semestre");
  redirect(formationUrl(await searchParams));
}
