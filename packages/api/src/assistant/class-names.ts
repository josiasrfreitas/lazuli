import type { Prisma } from "@lazuli/db";
import { classLabels } from "../catalog/class-labels.js";
import { semesterLabel } from "./sources/labels.js";
import { labelFields, structuralClassName } from "../classes/read-labels.js";

export const classNameFields = {
  ...labelFields,
  internalCode: true,
  semester: { select: { name: true, startDate: true, endDate: true } },
} satisfies Prisma.ClassSelect;
type ClassRow = Prisma.ClassGetPayload<{ select: typeof classNameFields }>;
type ClassEntry = { kind: "TURMA"; name: string; formerNames?: string[] };

export function classDirectory(rows: ClassRow[]): Map<string, ClassEntry> {
  const labels = classLabels(
    rows.map((row) => {
      const model = structuralClassName(row);
      return {
        id: row.id,
        model,
        local: /^TUR-\d{4}-[A-F0-9]{12}$/iu.test(row.internalCode) ? model : row.internalCode,
        semester: semesterLabel(row.semester),
      };
    }),
  );
  return new Map(
    rows.map((row) => {
      const name = labels.get(row.id)!.local;
      // The portal name may contain a teacher's name. Accept it as input only.
      const formerNames = [row.internalCode, row.portalClassName].filter((value) => value !== name);
      return [row.id, { kind: "TURMA", name, formerNames }];
    }),
  );
}
