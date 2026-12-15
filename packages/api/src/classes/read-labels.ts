import { modelClassName } from "@lazuli/domain";
import type { Prisma, TransactionClient } from "@lazuli/db";
import type { Row } from "../catalog/definition.js";

import { dateToTimeString } from "./time.js";
import { classLabels } from "../catalog/class-labels.js";
/** What `structuralClassName` needs of a class. */
export const labelFields = {
  id: true,
  portalClassName: true,
  scheduleType: true,
  format: true,
  semester: { select: { name: true } },
  sharedStage: { select: { internalCode: true, track: { select: { name: true } } } },
  scheduleSlots: {
    where: { deletedAt: null },
    select: { weekday: true, startTime: true, endTime: true },
  },
} satisfies Prisma.ClassSelect;
export function structuralClassName(
  row: Prisma.ClassGetPayload<{ select: typeof labelFields }>,
): string {
  return modelClassName({
    scheduleType: row.scheduleType,
    format: row.format,
    stageInternalCode: row.sharedStage?.internalCode,
    trackName: row.sharedStage?.track.name,
    slots: row.scheduleSlots.map((slot) => ({
      weekday: slot.weekday,
      startTime: dateToTimeString(slot.startTime),
      endTime: dateToTimeString(slot.endTime),
    })),
  });
}
// SQL returns one class id per group, or one of the two non-class buckets.
export async function labelClasses(
  db: Pick<TransactionClient, "class">,
  rows: readonly Row[],
): Promise<Row[]> {
  const axis = rows[0]?.["aluno.turma"] === undefined ? "turma" : "aluno.turma";
  const ids = [
    ...new Set(
      rows
        .map((row) => row[axis])
        .filter(
          (id): id is string =>
            typeof id === "string" && id !== "Sem turma" && id !== "Várias turmas",
        ),
    ),
  ];
  if (ids.length === 0) return [...rows];
  const labels = await readClassLabels(db, ids);
  return rows.map((row) => {
    const label = labels.get(String(row[axis]));
    if (!label && ids.includes(String(row[axis]))) throw new Error("Turma indisponível");
    return label ? { ...row, [axis]: label.local, _modelClass: label.model } : row;
  });
}
export async function readClassLabels(
  db: Pick<TransactionClient, "class">,
  ids: string[],
): Promise<ReturnType<typeof classLabels>> {
  const classes = await db.class.findMany({
    where: { id: { in: ids } },
    select: labelFields,
  });
  return classLabels(
    classes.map((row) => ({
      id: row.id,
      local: row.portalClassName,
      semester: row.semester.name,
      model: structuralClassName(row),
    })),
  );
}
