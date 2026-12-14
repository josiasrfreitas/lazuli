import { modelClassName } from "@lazuli/domain";
import type { TransactionClient } from "@lazuli/db";
import type { Row } from "./definition.js";

const timeStart = 11;
const timeEnd = 16;
type Label = { id: string; local: string; model: string; semester: string };

export function classLabels(classes: Label[]): Map<string, Label> {
  const ordered = classes.toSorted((left, right) => left.id.localeCompare(right.id));
  const result = new Map<string, Label>();
  const locals = new Map<string, number>();
  const models = new Map<string, number>();
  const duplicate = new Set<string>();
  const seen = new Set<string>();
  for (const { local } of ordered) {
    if (seen.has(local)) duplicate.add(local);
    seen.add(local);
  }
  for (const item of ordered) {
    const local = duplicate.has(item.local) ? item.local + " · " + item.semester : item.local;
    result.set(item.id, {
      ...item,
      local: numbered(locals, local),
      model: numbered(models, item.model),
    });
  }
  return result;
}
function numbered(counts: Map<string, number>, value: string): string {
  const count = (counts.get(value) ?? 0) + 1;
  counts.set(value, count);
  return count === 1 ? value : value + " · " + String(count);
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
  const classes = await db.class.findMany({
    where: { id: { in: ids } },
    select: {
      id: true,
      portalClassName: true,
      scheduleType: true,
      format: true,
      semester: { select: { name: true } },
      sharedStage: { select: { internalCode: true, track: { select: { name: true } } } },
      scheduleSlots: { select: { weekday: true, startTime: true, endTime: true } },
    },
  });
  const labels = classLabels(
    classes.map((row) => ({
      id: row.id,
      local: row.portalClassName,
      semester: row.semester.name,
      model: modelClassName({
        scheduleType: row.scheduleType,
        format: row.format,
        stageInternalCode: row.sharedStage?.internalCode,
        trackName: row.sharedStage?.track.name,
        slots: row.scheduleSlots.map((slot) => ({
          weekday: slot.weekday,
          startTime: slot.startTime.toISOString().slice(timeStart, timeEnd),
          endTime: slot.endTime.toISOString().slice(timeStart, timeEnd),
        })),
      }),
    })),
  );
  return rows.map((row) => {
    const label = labels.get(String(row[axis]));
    if (!label && ids.includes(String(row[axis]))) throw new Error("Turma indisponível");
    return label ? { ...row, [axis]: label.local, _modelClass: label.model } : row;
  });
}
export function modelClassRows(rows: readonly Row[]): Row[] {
  const axis = rows[0]?.["aluno.turma"] === undefined ? "turma" : "aluno.turma";
  return rows.map((row) =>
    row[axis] === undefined
      ? row
      : {
          ...row,
          [axis]:
            row._modelClass ??
            (row[axis] === "Sem turma" || row[axis] === "Várias turmas" ? row[axis] : "Turma"),
        },
  );
}
