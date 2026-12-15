import { defineCatalogItem } from "../definition.js";

export const usoEstagios = defineCatalogItem({
  key: "uso_estagios",
  title: "Uso dos estágios",
  description:
    "Quantidade atual de turmas e alunos por trilha e estágio do catálogo, inclusive legados. Não mede a fila por vagas.",
  provenance: { kind: "new-pending", read: "teachingPrograms.directory" },
  requires: [],
  period: "none",
  dimensions: {
    trilha: { label: "Trilha", type: "category", source: "controlled" },
    estagio: { label: "Estágio", type: "category", source: "controlled" },
  },
  groupBy: { default: ["trilha", "estagio"], min: 2, max: 2 },
  filters: {},
  measures: {
    turmas: {
      label: "Turmas",
      humanDescription:
        "São as turmas vinculadas hoje a esse estágio, inclusive de programas antigos.",
      type: "number",
    },
    alunos: {
      label: "Alunos",
      humanDescription:
        "São os alunos vinculados hoje a esse estágio. Quem só espera uma vaga fica de fora.",
      type: "number",
    },
  },
  export: { listing: "Estágios" },
  run: async (_request, reads) => {
    const { tracks } = await reads.teachingPrograms.directory();
    return {
      period: { kind: "none" },
      rows: tracks.flatMap((track) =>
        track.stages.map((stage) => ({
          trilha: track.name,
          estagio: stage.name,
          turmas: stage.classCount,
          alunos: stage.studentCount,
        })),
      ),
    };
  },
});
