import {
  HOME_GROUPS,
  HOME_GROUP_INFO,
  homeGroupCapability,
  pendingFields,
  type HomeItem,
  type HomeGroupKind,
} from "../../dashboard/home-model.js";
import { readHomePending } from "../../dashboard/home-pending.js";
import { holdsCapability } from "../../trpc/rbac.js";
import { classRows } from "./classes.js";
import { catalogLabels } from "./labels.js";
import {
  category,
  classReference,
  dateFields,
  day,
  field,
  limit,
  month,
  person,
  quantity,
  reference,
  SourceError,
  teacher,
  weekdays,
  type Source,
  type ReadContext,
} from "./contract.js";
import { candidates } from "./candidates.js";

type PendingItem = { kind: HomeGroupKind; item: HomeItem };
function studentId({ kind, item }: PendingItem): string | null {
  const student = item[pendingFields]?.studentId;
  if (student) return student;
  if (["health", "students", "documents", "contracts"].includes(kind)) return item.id;
  return item.action.kind === "appointment" ? (item.action.studentId ?? null) : null;
}
function visibleGroups(actor: ReadContext["actor"]): HomeGroupKind[] {
  return HOME_GROUPS.filter((kind) => {
    const capability = homeGroupCapability(kind);
    return !capability || holdsCapability(actor, capability);
  });
}
async function items({ actor, tx, now }: ReadContext): Promise<PendingItem[]> {
  const rows: PendingItem[] = [];
  for (const kind of visibleGroups(actor)) {
    const group = await readHomePending(tx, {
      kind,
      staffUserId: actor.id,
      now,
      period: "all",
      page: 1,
      pageSize: limit + 1,
    });
    if (group.total > group.items.length)
      throw new SourceError(
        "Uma fila do Início ultrapassou 5000 pendências. Consulte a lista no Início.",
      );
    for (const item of group.items) {
      rows.push({ kind, item });
    }
  }
  return rows;
}
function links(
  { kind, item }: PendingItem,
  token: (id: string) => string | null,
): Record<string, string | null> {
  return {
    aula: item.action.kind === "lesson" ? token(item.action.id) : null,
    contrato: kind === "renewals" ? token(item.id) : null,
    agendamento: item.action.kind === "appointment" ? token(item.action.id) : null,
    interessado: kind === "allocation" || kind === "placement" ? token(item.id) : null,
    ocorrencia: kind === "occurrences" ? token(item.id) : null,
  };
}
const titles = Object.fromEntries(HOME_GROUPS.map((kind) => [kind, HOME_GROUP_INFO[kind].title]));
export const pending: Source = {
  subject: "pendências do Início",
  key: "lista_pendencias",
  example: "tipo=students",
  meaning: "Item atual do Início por data exibida (pode faltar, não é necessariamente prazo).",
  date: {
    column: "data",
    basis: "snapshot",
    meaning: "Data exibida no Início, quando disponível.",
  },
  paths: ["dashboard.pending", "classes.list"],
  capabilities: [],
  columns: {
    data: field("Data", day),
    mes: field("Mês", month),
    tipo: field("Tipo", { ...category(Object.keys(titles), titles), visibleValues: visibleGroups }),
    area: field("Área", {
      ...category(["school", "admissions", "finance"], {
        school: "Escola",
        admissions: "Admissões",
        finance: "Financeiro",
      }),
      visibleValues: (actor) => [
        ...new Set(visibleGroups(actor).map((kind) => HOME_GROUP_INFO[kind].area)),
      ],
    }),
    pendencia: field("Pendência", reference),
    aluno: field("Aluno", person),
    professor: field("Professor", teacher),
    turma: field("Turma", classReference),
    aula: field("Aula", reference),
    contrato: field("Contrato", {
      ...reference,
      access: { read: ["contracts-receivables"], filter: [], group: [] },
    }),
    agendamento: field("Agendamento", reference),
    interessado: candidates.columns.interessado!,
    ocorrencia: field("Ocorrência", reference),
    idade_dias: field("Dias de espera", quantity("days")),
    dias_da_turma: field("Dias da turma", weekdays),
  },
  async query(context) {
    const rows = await items(context);
    const ids = new Set(rows.flatMap(({ item }) => item[pendingFields]?.classId ?? []));
    const groups =
      ids.size === 0
        ? []
        : await classRows(
            { ...context, columns: new Set(["dias_da_turma"]) },
            { ids: [...ids], labels: await catalogLabels(context) },
          );
    const days = new Map(groups.map((group) => [group.turma, group.dias_da_turma]));
    const token = (id?: string | null): string | null => (id ? context.references.token(id) : null);
    return rows.map(({ kind, item }) => {
      const extra = item[pendingFields];
      const turma = token(extra?.classId);
      return {
        ...dateFields(item.date),
        tipo: kind,
        area: HOME_GROUP_INFO[kind].area,
        pendencia: token("pendencia:" + kind + ":" + item.id),
        aluno: token(studentId({ kind, item })),
        professor: context.columns.has("professor") ? token(extra?.teacherId) : null,
        turma,
        ...links({ kind, item }, token),
        idade_dias: item.ageDays ?? null,
        dias_da_turma: turma ? (days.get(turma) ?? null) : null,
      };
    });
  },
};
