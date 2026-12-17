import { gradeDuringEnrollment } from "../../teachers/metrics-grades.js";
import { AcademicCompetence, AssessmentPhase } from "@lazuli/db/prisma";
import { studentProgressWhere } from "../../assessments/read.js";
import { dateOnly } from "../../assessments/data.js";
import { catalogLabels, type CatalogLabels } from "./labels.js";
import { classRows } from "./classes.js";
import { checkSize } from "./makeups.js";
import {
  category,
  dateFields,
  day,
  field,
  label,
  limit,
  month,
  person,
  quantity,
  reference,
  classReference,
  stage,
  weekdays,
  type Source,
  type ReadContext,
} from "./contract.js";

export function dateRange({ from, to }: ReadContext): { gte?: Date; lte?: Date } {
  return { ...(from ? { gte: new Date(from) } : {}), ...(to ? { lte: new Date(to) } : {}) };
}
export async function classDays(
  context: ReadContext,
  { ids, labels }: { ids: string[]; labels?: CatalogLabels },
): Promise<Map<string, string | null>> {
  if (ids.length === 0) return new Map();
  const rows = await classRows(
    { ...context, columns: new Set(["dias_da_turma"]) },
    { ids: [...new Set(ids)], labels: labels ?? (await catalogLabels(context)) },
  );
  return new Map(rows.map((row) => [row.turma, row.dias_da_turma]));
}

export const grades: Source = {
  key: "lista_notas",
  subject: "notas",
  example: "bloco=BLOCK_ONE",
  date: { column: "data", basis: "event", meaning: "Data da prova." },
  meaning:
    "Nota por aluno, bloco (BLOCK_ONE/BLOCK_TWO/RECOVERY) e competência, pela data da prova. Pareie blocos pela mesma avaliacao, mesmo se o aluno mudou de nível. Última prova pela data da prova. A nota permanece no histórico sem turma se não houver vínculo vigente no dia da prova. O dia da saída já fica fora.",
  paths: ["assessments.student", "classes.list"],
  capabilities: [],
  columns: {
    data: field("Data", day),
    mes: field("Mês", month),
    aluno: field("Aluno", person),
    avaliacao: field("Avaliação", reference),
    turma: field("Turma", classReference),
    estagio: field("Estágio", stage),
    trilha: field("Trilha", label),
    bloco: field(
      "Bloco",
      category(Object.values(AssessmentPhase), {
        BLOCK_ONE: "Bloco 1",
        BLOCK_TWO: "Bloco 2",
        RECOVERY: "Recuperação",
      }),
    ),
    prova: field(
      "Competência",
      category(Object.values(AcademicCompetence), {
        ORAL: "Oral",
        LISTENING: "Compreensão oral",
        WRITTEN: "Escrita",
        PARTICIPATION: "Participação",
      }),
    ),
    nota: field("Nota", quantity("points")),
    dias_da_turma: field("Dias da turma", weekdays),
  },
  async query(context) {
    const { tx, now, personIds, references } = context;
    const where = studentProgressWhere(now, personIds?.get("aluno"));
    const rows = await tx.assessmentGrade.findMany({
      where: {
        deletedAt: null,
        assessedOn: dateRange(context),
        assessment: { deletedAt: null, progressRecords: { some: where } },
      },
      take: limit + 1,
      select: {
        assessmentId: true,
        assessedOn: true,
        phase: true,
        competence: true,
        score: true,
        assessment: {
          select: {
            studentId: true,
            stageId: true,
            progressRecords: {
              where,
              orderBy: [{ startDate: "desc" }, { id: "asc" }],
              select: {
                startDate: true,
                endDate: true,
                enrollment: {
                  select: {
                    classId: true,
                    entryDate: true,
                    exitDate: true,
                    class: { select: { semester: { select: { startDate: true } } } },
                  },
                },
              },
            },
          },
        },
      },
    });
    checkSize(rows.length);
    const labels = await catalogLabels(context);
    const gradesByClass = rows.map((row) => {
      const classId = row.assessment.progressRecords.find((progress) =>
        gradeDuringEnrollment(row.assessedOn, {
          semesterStart: progress.enrollment.class.semester.startDate,
          enrollment: progress.enrollment,
          progress,
        }),
      )?.enrollment.classId;
      return { row, classId };
    });
    const days = await classDays(context, {
      labels,
      ids: gradesByClass.flatMap(({ classId }) => (classId ? [classId] : [])),
    });
    return gradesByClass.map(({ row, classId }) => {
      const turma = classId ? references.token(classId) : null;
      return {
        ...dateFields(dateOnly(row.assessedOn)),
        aluno: references.token(row.assessment.studentId),
        avaliacao: references.token(row.assessmentId),
        turma,
        estagio: labels.stage(row.assessment.stageId),
        trilha: labels.track(row.assessment.stageId),
        bloco: row.phase,
        prova: row.competence,
        nota: Number(row.score),
        dias_da_turma: turma ? (days.get(turma) ?? null) : null,
      };
    });
  },
};
