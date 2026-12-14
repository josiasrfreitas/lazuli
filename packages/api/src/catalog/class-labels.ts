import type { Row } from "./definition.js";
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
