import { defineCatalogItem, CatalogInputError } from "../definition.js";
const MAX_SEARCH = 80;
export const mediasTurma = defineCatalogItem({
  key: "medias_turma",
  title: "Médias da turma",
  description:
    "Frequência média (%) dos alunos atuais na janela do semestre da turma, saúde média (0–100) e contagens com dados. Cada aluno tem o mesmo peso.",
  provenance: { kind: "new-pending", read: "classes.rosterAverages" },
  requires: [],
  period: "none",
  dimensions: { turma: { label: "Turma", type: "category", source: "controlled" } },
  groupBy: { default: ["turma"], min: 1, max: 1 },
  filters: { turma: { label: "Nome exato da turma" } },
  measures: {
    frequencia_media: {
      label: "Frequência média",
      humanDescription:
        "É a média da frequência dos alunos atuais com dados no semestre. Cada aluno tem o mesmo peso.",
      type: "percent",
    },
    saude_media: {
      label: "Saúde média",
      humanDescription:
        "É a média dos índices de saúde escolar disponíveis, de zero a cem. Cada aluno tem o mesmo peso.",
      type: "number",
    },
    com_frequencia: {
      label: "Com frequência",
      humanDescription: "São os alunos atuais com frequência calculada no semestre da turma.",
      type: "number",
    },
    com_saude: {
      label: "Com índice de saúde",
      humanDescription: "São os alunos atuais com índice de saúde escolar disponível.",
      type: "number",
    },
  },
  export: { listing: "Turmas" },
  run: async (request, reads) => {
    const search = request.filters.turma;
    if (!search || search.length > MAX_SEARCH)
      throw new CatalogInputError("Informe o nome da turma em até 80 caracteres.");
    const matches = await reads.classes.list({ search });
    const exact = matches.rows.filter((row) => row.portalClassName === search);
    const group = exact[0];
    if (!group || exact.length !== 1 || matches.pageCount !== 1)
      throw new CatalogInputError("Informe o nome exato de uma única turma.");
    const { attendance, score } = await reads.classes.rosterAverages({ id: group.id });
    return {
      period: { kind: "none" },
      rows: [
        {
          _modelClass: group.modelLabel ?? null,
          turma: group.portalClassName,
          frequencia_media: attendance.average,
          saude_media: score.average,
          com_frequencia: attendance.count,
          com_saude: score.count,
        },
      ],
    };
  },
});
