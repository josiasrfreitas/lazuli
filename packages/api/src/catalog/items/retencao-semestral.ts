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
      humanDescription:
        "É a data limite para contar vencimentos e renovações de contratos. Ela não muda a contagem de matrículas e saídas.",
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
        "São os alunos da base que se transferiram no semestre ou saíram da turma anterior por transferência no recesso. A transferência no último dia do semestre anterior só vale para a base.",
      type: "number",
    },
    nos_dois: {
      label: "Nos dois",
      humanDescription:
        "São os alunos da base que tiveram matrícula no semestre analisado. Contam as entradas até o fim do semestre ou até hoje, se ainda estiver em andamento.",
      type: "number",
    },
    entradas: {
      label: "Entradas",
      humanDescription:
        "São os alunos que entraram no semestre analisado e não faziam parte da base anterior. Entradas futuras ficam de fora.",
      type: "number",
    },
    saidas_novas: {
      label: "Saídas entre novos",
      humanDescription:
        "São os alunos de fora da base que entraram no semestre analisado e depois desistiram. Só contam os que não voltaram até o fim do semestre ou até hoje, se ainda estiver em andamento.",
      type: "number",
    },
    apenas_origem: {
      label: "Apenas origem",
      humanDescription:
        "São os alunos da base sem matrícula no semestre analisado. A conta vai até o fim do semestre ou até hoje, se ainda estiver em andamento.",
      type: "number",
    },
    saidas: {
      label: "Saídas",
      humanDescription:
        "São os alunos da base que desistiram e não voltaram até o fim do semestre analisado ou até hoje, se ainda estiver em andamento.",
      type: "number",
    },
    sem_confirmacao: {
      label: "Sem confirmação",
      humanDescription:
        "São os alunos da base sem nova matrícula, saída confirmada ou contrato em vigor. Vale o fim do semestre analisado ou hoje, se ainda estiver em andamento.",
      type: "number",
    },
    rescisoes: {
      label: "Rescisões",
      humanDescription:
        "São os alunos da base que desistiram com rescisão de contrato. Só entram os que não voltaram até o fim do semestre analisado ou até hoje, se ainda estiver em andamento.",
      type: "number",
    },
    vencimentos: {
      label: "Alunos com vencimento",
      humanDescription:
        "São os alunos com contrato que vence no semestre até a data indicada em “Renovações até”. Cada aluno conta uma vez.",
      type: "number",
    },
    renovacoes: {
      label: "Alunos que renovaram",
      humanDescription:
        "São os alunos desse grupo de vencimentos que renovaram o contrato até a data indicada em “Renovações até”.",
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
