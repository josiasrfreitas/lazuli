import { OperationsPage } from "~/features/finance-analytics/operations-page";
import { requirePageAccess } from "~/lib/require-access";
import type { ReactElement } from "react";

export default async function Page(): Promise<ReactElement> {
  await requirePageAccess("/comercial/analytics");
  return <OperationsPage />;
}
