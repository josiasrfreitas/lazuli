import { defineCatalogItem } from "../definition.js";

export const horasProgramadas = defineCatalogItem({
  key: "horas_programadas",
  title: "Carga dos programas",
  description:
    "Horas-aula programadas e minutos semanais por estágio e modalidade do catálogo atual. Não conta aulas já dadas.",
  provenance: { kind: "new-pending", read: "teachingPrograms.directory" },
  requires: [],
  period: "none",
  dimensions: {
    trilha: { label: "Trilha", type: "category", source: "controlled" },
    estagio: { label: "Estágio", type: "category", source: "controlled" },
    modalidade: { label: "Modalidade", type: "category", source: "controlled" },
  },
  groupBy: { default: ["trilha", "estagio", "modalidade"], min: 3, max: 3 },
  filters: {},
  measures: {
    minutos_semanais: {
      label: "Minutos semanais",
      humanDescription: "É a duração semanal prevista para essa modalidade, em minutos.",
      type: "number",
    },
    horas: {
      label: "Horas",
      humanDescription:
        "É a quantidade de horas de aula programadas para o estágio nessa modalidade. As aulas ainda podem estar por acontecer.",
      type: "number",
    },
  },
  export: { listing: "Estágios" },
  run: async (_request, reads) => {
    const { tracks } = await reads.teachingPrograms.directory();
    return {
      period: { kind: "none" },
      rows: tracks.flatMap((track) =>
        track.stages.flatMap((stage) =>
          stage.teachingPrograms.map((program) => ({
            trilha: track.name,
            estagio: stage.name,
            modalidade: program.scheduleType,
            minutos_semanais: program.modality.weeklyMinutes,
            horas: program._count.teachingHours,
          })),
        ),
      ),
    };
  },
});
