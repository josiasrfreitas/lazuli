import { enrolledOn } from "@lazuli/db/enrollment-on";
import { saoPauloDateOnly } from "@lazuli/domain";
import { sql } from "kysely";
import { classRows } from "./classes.js";
import { catalogLabels, semesterLabel } from "./labels.js";
import {
  category,
  dateFields,
  day,
  field,
  flag,
  label,
  limit,
  month,
  person,
  classReference,
  stage,
  weekdays,
  type Source,
} from "./contract.js";
import { complete } from "./events.js";

type Campaign = {
  day: string;
  student_id: string;
  turma: string;
  origin_stage_id: string | null;
  origin_stage: string | null;
  name: string;
  startDate: Date;
  endDate: Date;
  status: string;
  destination_id: string | null;
  destination: string;
  confirmed: string | null;
  published: string | null;
  declined: string | null;
  has_proposal: boolean;
};
function response(row: Campaign): string {
  if (row.published) return "aceita";
  if (row.declined) return "recusada";
  return row.has_proposal ? "sem resposta" : "não publicada";
}
export const renewals: Source = {
  subject: "rematrículas",
  key: "lista_rematriculas",
  example: "situacao=Pendente",
  meaning:
    "Turma e estagio_atual são da origem, pelo progresso individual no fim do semestre. Todos os elegíveis por início do semestre alvo, inclusive sem proposta. Publicação exige publicada=true, recusa exige recusada=true. situacao é da campanha, confirmacao também inclui entrada direta. Já garantiu o semestre alvo só com situacao=Confirmou. estuda_hoje fala do semestre corrente, não do alvo.",
  date: {
    column: "data",
    basis: "snapshot",
    meaning: "Início do semestre alvo, situação de hoje.",
  },
  paths: ["dashboard.reenrollment", "semesterOrganization.students", "classes.list"],
  capabilities: [],
  columns: {
    data: field("Data", day),
    mes: field("Mês", month),
    aluno: field("Aluno", person),
    turma: field("Turma de origem", classReference),
    semestre: field("Semestre alvo", label),
    situacao: field(
      "Situação",
      category(["Confirmou", "Não continua", "Pendente"], {
        Confirmou: "Confirmou",
        "Não continua": "Não continua",
        Pendente: "Pendente",
      }),
    ),
    estagio_destino: field("Estágio de destino", stage),
    confirmacao: field("Confirmação", day),
    estuda_hoje: field("Estuda hoje", flag),
    tem_proposta: field("Tem proposta", flag),
    publicada: field("Publicada", flag),
    publicada_em: field("Publicada em", day),
    recusada: field("Recusada", flag),
    recusada_em: field("Recusada em", day),
    resposta: field("Resposta", label),
    dias_da_turma: field("Dias da turma", weekdays),
    estagio_atual: field("Estágio de origem", stage),
  },
  async query(context) {
    const { rematricula, classAtDate } = await import("../../agent-data/index.js");
    const { tx, now, from, to, personIds, references } = context;
    const today = saoPauloDateOnly(now);
    const source = rematricula.source({
      today,
      db: tx.$kysely,
      request: { filters: [], groupBy: [] },
    });
    const school = classAtDate(sql<Date>`event.origin_end`, "campaign");
    const ids = personIds?.get("aluno");
    const result = await sql<Campaign>`
      select event.day::text as day,event.student_id, school.turma,school.stage_id origin_stage_id,school.estagio origin_stage,period.name,period.start_date "startDate",period.end_date "endDate",
      event.situacao_rematricula status,event.destination_id,event.estagio_destino destination,event.renewed_on::text confirmed,
      event.confirmed_on::text published,event.declined_on::text declined,event.has_proposal
      from ${source} join "Semester" period on period.id=event.id join "Student" student on student.id=event.student_id
      cross join lateral (${school}) school
      where ${from ? sql`event.day>=${from}::date` : sql`true`} and ${to ? sql`event.day<=${to}::date` : sql`true`}
      and ${ids ? sql`event.student_id=any(${ids}::uuid[])` : sql`true`} limit ${limit + 1}
    `.execute(tx.$kysely);
    const rows = complete(result.rows);
    const labels = await catalogLabels(context);
    const classes = await classRows(context, {
      ids: rows.map((row) => row.turma).filter((id) => /^[a-f0-9-]{36}$/u.test(id)),
      labels,
    });
    const byClass = new Map(classes.map((row) => [row.turma, row]));
    const active = await tx.enrollment.findMany({
      where: {
        ...enrolledOn(new Date(today)),
        studentId: { in: rows.map((row) => row.student_id) },
      },
      select: { studentId: true },
    });
    const enrolled = new Set(active.map((row) => row.studentId));
    return rows.map((row) => {
      const turma = references.token(row.turma);
      const group = byClass.get(turma);
      return {
        ...dateFields(row.day),
        aluno: references.token(row.student_id),
        turma,
        semestre: semesterLabel(row),
        situacao: row.status,
        estagio_destino: labels.stage(row.destination_id) ?? row.destination,
        confirmacao: row.confirmed,
        estuda_hoje: enrolled.has(row.student_id),
        tem_proposta: row.has_proposal,
        publicada: !!row.published,
        publicada_em: row.published,
        recusada: !!row.declined,
        recusada_em: row.declined,
        resposta: response(row),
        dias_da_turma: group?.dias_da_turma ?? null,
        estagio_atual: labels.stage(row.origin_stage_id) ?? row.origin_stage ?? "Sem estágio",
      };
    });
  },
};
