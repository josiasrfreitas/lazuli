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
    inicio: {
      label: "Início",
      humanDescription: "É a data inicial do período analisado para o professor.",
      type: "date",
    },
    fim: {
      label: "Fim",
      humanDescription: "É o último dia considerado nos indicadores do professor.",
      type: "date",
    },
    alunos: {
      label: "Alunos",
      humanDescription: "São os alunos atuais do professor.",
      type: "number",
    },
    avaliados: {
      label: "Avaliados",
      humanDescription: "São os alunos que têm avaliação com nota.",
      type: "number",
    },
    notas: {
      label: "Notas",
      humanDescription: "É a quantidade de notas registradas. Um aluno pode ter várias.",
      type: "number",
    },
    media: {
      label: "Média",
      humanDescription:
        "É a média das notas dos alunos do professor. Primeiro se calcula a média de cada aluno, para que todos tenham o mesmo peso.",
      type: "number",
    },
    saude: {
      label: "Saúde",
      humanDescription: "É a média dos índices de saúde escolar disponíveis entre os alunos.",
      type: "number",
    },
    minutos_ausentes: {
      label: "Minutos ausentes",
      humanDescription: "É a soma dos minutos de aula perdidos por falta.",
      type: "number",
    },
    chamadas: {
      label: "Chamadas",
      humanDescription: "É a quantidade de chamadas que já deveriam ter sido feitas.",
      type: "number",
    },
    confirmadas: {
      label: "Confirmadas",
      humanDescription: "São as chamadas que já tiveram confirmação.",
      type: "number",
    },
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
