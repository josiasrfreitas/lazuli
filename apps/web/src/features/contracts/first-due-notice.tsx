import type { ReactElement } from "react";
import copyPt from "../../i18n/pt";
import { parseDateBR } from "~/lib/masks";
import type { ContractFields } from "./contract-form-model";

/** The first due date stays where it was put, so moving the term may leave it outside. */
export function FirstDueNotice({
  due,
  fields,
}: {
  due: string | undefined;
  fields: Pick<ContractFields, "firstDueDate" | "endsOn">;
}): ReactElement | null {
  const date = parseDateBR(due ?? "");
  const start = parseDateBR(fields.firstDueDate);
  const end = parseDateBR(fields.endsOn);
  const outside = date && ((start && date < start) || (end && date > end));
  return outside ? (
    <p role="status" className="mt-2 text-caption text-muted-foreground">
      {copyPt.firstDueDateOutsideTheTerm}
    </p>
  ) : null;
}
