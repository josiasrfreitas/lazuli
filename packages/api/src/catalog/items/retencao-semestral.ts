import { defineCatalogItem, CatalogInputError, catalogSemester } from "../definition.js";
const ages = ["Até 11 anos", "12 a 17 anos", "18 anos ou mais", "Idade não informada"] as const;
function retentionGroup(dimension: string): "school" | "teacher" | "age" {
  if (dimension === "professor") return "teacher";
  return dimension === "escola" ? "school" : "age";
}
export const retencaoSemestral = defineCatalogItem({
  key: "retencao_semestral",
  title: "Retenção e renovação",
  description:
    "Alunos na virada de semestre por escola, faixa etária ou professor. Distingue saídas registradas de casos sem confirmação. Vencimentos e renovações contam alunos até o corte.",
  provenance: { kind: "mirrors", read: "dashboard.pedagogicalRetention" },
  requires: [],
  period: "semester",
  dimensions: {
    escola: { label: "Escola", type: "category", source: "controlled" },
    faixa_etaria: { label: "Faixa etária", type: "category", source: "controlled" },
    professor: {
      label: "Professor",
      type: "text",
      identifiesPerson: true,
      requires: ["teacher-performance"],
    },
  },
  groupBy: { default: ["escola"], min: 1, max: 1 },
  filters: {
    professor: {
      identifiesPerson: true,
      label: "Nome completo do professor",
      requires: ["teacher-performance"],
    },
    faixa_etaria: { label: "Faixa etária", values: ages },
    ate: { label: "Renovações até (AAAA-MM-DD)" },
  },
  measures: {
    anterior: { label: "Anterior", type: "category", source: "controlled" },
    ate: { label: "Renovações até", type: "date" },
    base: { label: "Base", type: "number" },
    transferencias: { label: "Transferências", type: "number" },
    nos_dois: { label: "Nos dois", type: "number" },
    entradas: { label: "Entradas", type: "number" },
    saidas_novas: { label: "Saídas entre novos", type: "number" },
    apenas_origem: { label: "Apenas origem", type: "number" },
    saidas: { label: "Saídas", type: "number" },
    sem_confirmacao: { label: "Sem confirmação", type: "number" },
    rescisoes: { label: "Rescisões", type: "number" },
    vencimentos: { label: "Alunos com vencimento", type: "number" },
    renovacoes: { label: "Alunos que renovaram", type: "number" },
  },
  export: {},
  run: async (request, reads) => {
    const { period, periodId } = await catalogSemester(request, reads);
    const dimension = request.groupBy[0]!;
    const { professor, faixa_etaria, ate } = request.filters;
    const ageBand = ages.find((value) => value === faixa_etaria);
    const teachers =
      professor === undefined ? undefined : await reads.dashboard.pedagogicalRetentionTeachers();
    const teacherIds = teachers
      ?.filter((teacher) => teacher.label === professor)
      .map((teacher) => teacher.id);
    if (teacherIds?.length === 0) throw new CatalogInputError("Professor não encontrado.");
    if (
      ate !== undefined &&
      (!/^20\d{2}-\d{2}-\d{2}$/u.test(ate) ||
        !Number.isFinite(Date.parse(ate)) ||
        !new Date(ate).toISOString().startsWith(ate))
    )
      throw new CatalogInputError("Informe uma data válida (AAAA-MM-DD).");
    const { rows, cutoff } = await reads.dashboard.pedagogicalRetention({
      periodId,
      group: retentionGroup(dimension),
      through: ate,
      ageBand,
      teacherIds,
    });
    return {
      period,
      rows: rows.map((row) => ({
        [dimension]: row.label,
        anterior: row.previous,
        ate: cutoff,
        base: row.base,
        transferencias: row.transferred,
        nos_dois: row.both,
        entradas: row.entrants,
        saidas_novas: row.entrantExits,
        apenas_origem: row.originOnly,
        saidas: row.exited,
        sem_confirmacao: row.pending,
        rescisoes: row.terminated,
        vencimentos: row.due,
        renovacoes: row.renewed,
      })),
    };
  },
});
