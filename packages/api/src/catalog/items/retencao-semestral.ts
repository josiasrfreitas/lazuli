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
    anterior: {
      label: "Anterior",
      humanDescription: "É o semestre anterior usado na comparação.",
      type: "category",
      source: "controlled",
    },
    ate: {
      label: "Renovações até",
      humanDescription: "É a última data considerada para as renovações.",
      type: "date",
    },
    base: {
      label: "Base",
      humanDescription:
        "São os alunos matriculados no fim do semestre anterior. Quem concluiu ou se transferiu no último dia também conta.",
      type: "number",
    },
    transferencias: {
      label: "Transferências",
      humanDescription:
        "São os alunos do fim do semestre anterior com transferência registrada na virada ou no semestre atual.",
      type: "number",
    },
    nos_dois: {
      label: "Nos dois",
      humanDescription:
        "São os alunos do fim do semestre anterior que tiveram matrícula no atual até a data considerada.",
      type: "number",
    },
    entradas: {
      label: "Entradas",
      humanDescription:
        "São os alunos do semestre atual que não estavam na escola no fim do anterior. Podem já ter estudado aqui antes.",
      type: "number",
    },
    saidas_novas: {
      label: "Saídas entre novos",
      humanDescription:
        "São os alunos que chegaram neste semestre e desistiram sem voltar até a data considerada. Quem estava na escola no fim do semestre anterior fica de fora.",
      type: "number",
    },
    apenas_origem: {
      label: "Apenas origem",
      humanDescription:
        "São os alunos do fim do semestre anterior que ainda não tiveram matrícula no atual até a data considerada.",
      type: "number",
    },
    saidas: {
      label: "Saídas",
      humanDescription:
        "São os alunos do fim do semestre anterior que desistiram e não voltaram até a data considerada.",
      type: "number",
    },
    sem_confirmacao: {
      label: "Sem confirmação",
      humanDescription:
        "São os alunos do fim do semestre anterior sem matrícula no atual. Quem saiu por desistência ou ainda tem contrato em vigor fica de fora.",
      type: "number",
    },
    rescisoes: {
      label: "Rescisões",
      humanDescription:
        "São os alunos do fim do semestre anterior que desistiram e não voltaram até a data considerada. Só entram saídas ligadas à rescisão de contrato.",
      type: "number",
    },
    vencimentos: {
      label: "Alunos com vencimento",
      humanDescription:
        "São os alunos com contrato vencendo no semestre até a data considerada. Cada aluno conta uma vez.",
      type: "number",
    },
    renovacoes: {
      label: "Alunos que renovaram",
      humanDescription:
        "São os alunos desse grupo de vencimentos que renovaram o contrato até a data considerada.",
      type: "number",
    },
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
