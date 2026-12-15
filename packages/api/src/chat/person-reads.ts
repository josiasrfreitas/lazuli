import { availableStaffRoles } from "@lazuli/auth/roles";
import { missingCapability } from "../catalog/run.js";
import { neutralRows } from "../catalog/neutral.js";
import type { Reading } from "./evidence.js";
import type { ChatRun } from "./run.js";
import type { DirectoryEntry, Person, Pseudonyms, Table } from "./pseudonyms.js";

export type Directory = {
  people: DirectoryEntry[];
  classes: { id: string; internalCode: string }[];
};
export async function readDirectory(run: ChatRun): Promise<Directory> {
  return run.store.readTool(async (tx) => {
    const session = { staffUser: run.access, client: "chat" } as const;
    const actor = await tx.user.findFirst({
      where: { id: run.staffUser.id, deletedAt: null, isEnabled: true },
      select: {
        id: true,
        email: true,
        role: true,
        isEnabled: true,
        employeeProfile: { select: { userId: true } },
        teacherProfile: { select: { departureDate: true, deletedAt: true } },
      },
    });
    if (
      !actor ||
      !availableStaffRoles(actor, run.startedAt).includes(run.staffUser.role) ||
      (run.staffUser.role !== "SYSTEM_ADMIN" && run.staffUser.role !== run.access.role) ||
      missingCapability(session, [])
    )
      throw new Error("Acesso indisponível");
    const people: DirectoryEntry[] = [];
    const where = { deletedAt: null };
    const select = { id: true, fullName: true };
    const named = { id: true, name: true };
    function add(kind: Person, rows: { id: string; fullName: string }[]) {
      for (const { id, fullName } of rows) people.push({ kind, id, name: fullName });
    }
    add("ALUNO", await tx.student.findMany({ where, select }));
    add(
      "RESPONSAVEL",
      await tx.guardian.findMany({ where: { ...where, students: { some: where } }, select }),
    );
    add("INTERESSADO", await tx.admissionCandidate.findMany({ where, select }));
    if (!missingCapability(session, ["contracts-receivables"]))
      for (const row of await tx.payer.findMany({ where, select: named }))
        people.push({ ...row, kind: "PAGADOR" });
    if (!missingCapability(session, ["expenses"]))
      for (const row of await tx.supplier.findMany({ where, select: named }))
        people.push({ ...row, kind: "FORNECEDOR" });
    if (!missingCapability(session, ["teacher-performance"])) {
      const staff = await tx.user.findMany({
        where,
        select: {
          ...named,
          teacherProfile: { select: { deletedAt: true } },
          employeeProfile: { select: { userId: true } },
        },
      });
      for (const row of staff) {
        if (row.teacherProfile?.deletedAt === null)
          people.push({ id: row.id, name: row.name, kind: "PROFESSOR" });
        else if (row.employeeProfile)
          people.push({ id: row.id, name: row.name, kind: "COLABORADOR" });
      }
    }
    const classes = await tx.class.findMany({ where, select: { id: true, internalCode: true } });
    return { people, classes };
  });
}

// Semantic axes and fixed catalog columns. In lead reports "responsavel" is the staff owner.
const axes = new Map<string, Person>([
  ["aluno", "ALUNO"],
  ["pagador", "PAGADOR"],
  ["pagador_contrato", "PAGADOR"],
  ["docente_responsavel", "PROFESSOR"],
  ["docente", "PROFESSOR"],
  ["professor", "PROFESSOR"],
  ["fornecedor", "FORNECEDOR"],
  ["responsavel", "COLABORADOR"],
]);

export function detailRows({ result }: Reading, mask: Pseudonyms, directory: Directory) {
  const columns: Table["columns"][number][] = [];
  const rows = neutralRows(result.rows).map((row) => ({ ...row }));
  for (const field of result.columns) {
    const { name, type, identifiesPerson } = field;
    if (identifiesPerson) {
      const person = axes.get(name);
      if (!person) continue;
      const idColumn = name + "_id";
      columns.push({ name, type: "text", person, idColumn });
      for (const row of rows) {
        const id = row[idColumn];
        const matches = directory.people.filter(
          (entry) => entry.kind === person && (id ? entry.id === id : entry.name === row[name]),
        );
        row[idColumn] = matches.length === 1 ? matches[0]!.id : null;
      }
    } else if (type === "number" || type === "money" || type === "percent")
      columns.push({ name, type: "number" });
    else if (type === "date") columns.push({ name, type });
    else if (field.controlled) columns.push({ name, type: "text", kind: "category" });
  }
  if (!columns.some((field) => field.person)) return undefined;
  return mask.maskPayload({ name: result.item, columns, rows }).rows;
}
