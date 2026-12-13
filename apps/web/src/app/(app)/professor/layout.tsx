import type { ReactNode } from "react";
import { requirePageAccess } from "~/lib/require-access";
export default async function TeacherLayout({
  children,
}: {
  children: ReactNode;
}): Promise<ReactNode> {
  await requirePageAccess("/professor");
  return children;
}
