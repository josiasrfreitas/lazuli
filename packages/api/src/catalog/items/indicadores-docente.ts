import { defineCatalogItem, CatalogInputError } from "../definition.js";

export const indicadoresDocente = defineCatalogItem({
  key: "indicadores_docente",
  title: "Acompanhamento das turmas atuais",
  description:
    "Alunos atuais, notas, saúde média, faltas em minutos e chamadas desde o início dos períodos atuais do docente. Não atribui causalidade ao professor.",
  provenance: { kind: "new-pending", read: "teachers.metrics" },
  requires: ["teacher-performance"],
  period: "none",
  dimensions: {},
  groupBy: { default: [], min: 0, max: 0 },
  filters: {
    professor: {
      identifiesPerson: true,
      label: "Identificador do docente (UUID)",
      requires: ["teacher-performance"],
    },
  },
  measures: {
    inicio: { label: "Início", type: "date" },
    fim: { label: "Fim", type: "date" },
    alunos: { label: "Alunos", type: "number" },
    avaliados: { label: "Avaliados", type: "number" },
    notas: { label: "Notas", type: "number" },
    media: { label: "Média", type: "number" },
    saude: { label: "Saúde", type: "number" },
    minutos_ausentes: { label: "Minutos ausentes", type: "number" },
    chamadas: { label: "Chamadas", type: "number" },
    confirmadas: { label: "Confirmadas", type: "number" },
  },
  export: {},
  run: async (request, reads) => {
    const id = request.filters.professor;
    if (!id || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu.test(id))
      throw new CatalogInputError("Informe o identificador do professor.");
    const data = await reads.teachers.metrics({ id });
    return {
      period: { kind: "none" },
      rows: [
        {
          inicio: data.from,
          fim: data.through,
          alunos: data.studentCount,
          avaliados: data.assessedStudents,
          notas: data.gradeCount,
          media: data.grades,
          saude: data.score,
          minutos_ausentes: data.attendance.absentMinutes,
          chamadas: data.calls.due,
          confirmadas: data.calls.confirmed,
        },
      ],
    };
  },
});
