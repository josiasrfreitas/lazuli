import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { TRPCError } from "@trpc/server";

import { defineCatalogItem } from "../../src/catalog/definition.js";
import { monthlyRevenue } from "../../src/catalog/items/monthly-revenue.js";
import { runCatalogItem, runCatalogKey } from "../../src/catalog/run.js";
import { personLevelItem, sessionFor } from "../support/catalog-fixtures.js";
import { CANNED, recordingReads } from "../support/catalog-reads.js";
import type { Profile } from "../support/catalog-probes.js";

function session(
  profile: Profile,
  client: "app" | "chat" = "app",
): ReturnType<typeof sessionFor> & { calls: ReturnType<typeof recordingReads>["calls"] } {
  const { reads, calls } = recordingReads(CANNED);
  return { ...sessionFor(profile, { client, reads }), calls };
}

void describe("indicadores_pedagogicos", () => {
  void it("reads the current semester by age band and returns the panel's numbers unrounded", async () => {
    const admin = session("SECRETARY");
    const result = await runCatalogKey(admin, { key: "indicadores_pedagogicos" });

    assert.deepEqual(admin.calls, [
      { path: "dashboard.pedagogicalPeriods", input: undefined },
      {
        path: "dashboard.pedagogicalIndicators",
        input: { periodId: "00000000-0000-0000-0000-00000000d002", group: "age" },
      },
    ]);
    assert.equal(result.status, "ok");
    if (result.status !== "ok") return;
    assert.deepEqual(result.period, {
      kind: "semester",
      name: "2026.2",
      start: "2026-08-01",
      end: "2026-12-20",
    });
    assert.deepEqual(result.rows, [
      {
        faixa_etaria: "Até 11 anos",
        alunos: 12,
        frequencia_pct: 88.123,
        nota_media: 7.5,
        saude_media: 81.25,
        ocorrencias: 3,
      },
      {
        faixa_etaria: "12 a 17 anos",
        alunos: 8,
        frequencia_pct: null,
        nota_media: null,
        saude_media: null,
        ocorrencias: null,
      },
    ]);
    assert.deepEqual(result.model.rows, result.rows);
  });

  void it("groups by teacher for whoever holds teacher-performance, and keeps teachers' names from the model", async () => {
    const admin = session("ADMIN", "chat");
    const result = await runCatalogKey(admin, {
      key: "indicadores_pedagogicos",
      input: { groupBy: ["professor"], period: { semester: "2026.1" } },
    });

    assert.equal(admin.calls[1]?.input?.group, "teacher");
    assert.equal(admin.calls[1]?.input?.periodId, "00000000-0000-0000-0000-00000000d001");
    assert.equal(result.status === "ok" && result.rows[0]?.professor, "Professora Ana");
    assert.equal(result.status === "ok" && /Ana|Beto/u.test(JSON.stringify(result.model)), false);
  });

  void it("withholds teacher extrema even when sorting and limiting to one teacher", async () => {
    const result = await runCatalogKey(session("ADMIN", "chat"), {
      key: "indicadores_pedagogicos",
      input: { groupBy: ["professor"], sort: { column: "alunos", direction: "desc" }, limit: 1 },
    });
    assert.equal(result.status, "ok");
    if (result.status !== "ok") return;
    assert.equal(result.rows.length, 1);
    assert.equal(result.model.rows, undefined);
    assert.equal(result.model.rowCount, 2);
    const students = result.model.columns.find((column) => column.name === "alunos");
    assert.equal(students?.mean, undefined);
    assert.equal(students?.min, undefined);
    assert.equal(students?.max, undefined);
  });

  void it("refuses grouping by teacher to COORDINATOR before reading anything", async () => {
    const coordinator = session("COORDINATOR");
    const result = await runCatalogKey(coordinator, {
      key: "indicadores_pedagogicos",
      input: { groupBy: ["professor"] },
    });

    assert.deepEqual(result, { status: "denied", dataClass: "teacher-performance" });
    assert.deepEqual(coordinator.calls, []);
  });

  void it("names the existing semesters when asked for one that does not exist", async () => {
    const result = await runCatalogKey(session("ADMIN"), {
      key: "indicadores_pedagogicos",
      input: { period: { semester: "1999.1" } },
    });

    assert.deepEqual(result, {
      status: "invalid",
      message: 'semestre "1999.1" não existe; semestres: 2026.2, 2026.1',
    });
  });
});

void describe("receita_mensal", () => {
  void it("sends monthly school revenue rows with short-period summaries", async () => {
    const result = await runCatalogKey(session("ADMIN", "chat"), {
      key: "receita_mensal",
      input: { period: { from: "2026-01", to: "2026-02" } },
    });
    assert.equal(result.status, "ok");
    if (result.status !== "ok") return;
    assert.equal(result.rows.length, 2);
    assert.deepEqual(result.model.rows, result.rows);
    assert.equal(typeof result.model.columns[1]?.sum, "number");
    assert.deepEqual(
      result.definitions?.map((field) => field.name),
      ["previsto", "recebido", "em_aberto", "recebido_pct"],
    );
    assert.match(result.definitions!.at(-1)!.description, /cem por cento/u);
    assert.doesNotMatch(JSON.stringify(result.model), /cem por cento/u);
  });

  void it("rejects a person column on a school-wide item", () => {
    assert.throws(
      () =>
        defineCatalogItem({
          ...monthlyRevenue,
          population: "school",
          measures: {
            aluno: {
              label: "Matrícula",
              humanDescription: "Matrícula no período.",
              type: "number",
              identifiesPerson: true,
            },
          },
        }),
      /school/u,
    );
  });

  void it("rejects a teacher dimension even without a person flag on a school-wide item", () => {
    assert.throws(
      () =>
        defineCatalogItem({
          ...monthlyRevenue,
          population: "school",
          dimensions: {
            ...monthlyRevenue.dimensions,
            professor: { label: "Professor", type: "category", source: "free-text" },
          },
        }),
      /school/u,
    );
  });

  void it("rejects a class filter on a school-wide item", () => {
    assert.throws(
      () =>
        defineCatalogItem({
          ...monthlyRevenue,
          population: "school",
          filters: { turma: { label: "Turma" } },
        }),
      /school/u,
    );
  });

  void it("defaults to January through the current month and converts cents to reais", async () => {
    const admin = session("ADMIN");
    const result = await runCatalogKey(admin, { key: "receita_mensal" });

    assert.deepEqual(admin.calls, [{ path: "finance.analytics", input: { year: 2026 } }]);
    assert.equal(result.status, "ok");
    if (result.status !== "ok") return;
    assert.deepEqual(result.period, { kind: "months", from: "2026-01", to: "2026-12" });
    assert.equal(result.rows.length, 12);
    assert.deepEqual(result.rows[1], {
      mes: "2026-02",
      previsto: 1000.01,
      recebido: 500.5,
      em_aberto: 499.5,
      recebido_pct: 50.05,
    });
  });

  void it("reads every year a period touches and keeps only its months", async () => {
    const admin = session("SYSTEM_ADMIN", "chat");
    const result = await runCatalogKey(admin, {
      key: "receita_mensal",
      input: { period: { from: "2025-11", to: "2026-02" } },
    });

    assert.deepEqual(
      admin.calls.map((call) => call.input?.year),
      [2025, 2026],
    );
    assert.deepEqual(result.status === "ok" && result.rows.map((row) => row.mes), [
      "2025-11",
      "2025-12",
      "2026-01",
      "2026-02",
    ]);
  });

  void it("refuses COORDINATOR and SECRETARY before reading anything, with no row count", async () => {
    for (const profile of ["COORDINATOR", "SECRETARY"] as const) {
      const restricted = session(profile, "chat");
      const result = await runCatalogKey(restricted, { key: "receita_mensal" });

      assert.deepEqual(Object.keys(result).toSorted(), ["dataClass", "status"]);
      assert.deepEqual(result, { status: "denied", dataClass: "revenue-totals" });
      assert.deepEqual(restricted.calls, []);
    }
  });
});

void describe("catalog failure boundary", () => {
  void it("returns a bare failure for database and nested procedure errors", async () => {
    const error = new Error("private student data");
    for (const failure of [error, new TRPCError({ code: "INTERNAL_SERVER_ERROR", cause: error })]) {
      const result = await runCatalogItem(session("ADMIN", "chat"), {
        item: { ...personLevelItem, run: () => Promise.reject(failure) },
      });
      assert.deepEqual(result, { status: "error" });
    }
  });

  void it("maps a forbidden read to a denial without the procedure message", async () => {
    const result = await runCatalogItem(session("ADMIN", "chat"), {
      item: {
        ...personLevelItem,
        run: () =>
          Promise.reject(
            new TRPCError({
              code: "FORBIDDEN",
              message: "private student data",
            }),
          ),
      },
    });
    assert.deepEqual(result, { status: "denied", dataClass: "procedure" });
  });
});

void it("demanda_por_estagio preserves the procedure values", async () => {
  const admin = session("SYSTEM_ADMIN");
  const result = await runCatalogKey(admin, { key: "demanda_por_estagio" });
  assert.equal(admin.calls.at(-1)?.path, "dashboard.pedagogicalDemand");
  assert.deepEqual(result.status === "ok" && result.rows[0], {
    estagio: "E1",
    fila_regular: 5,
    nao_informada: 3,
    entradas_ppt: 1,
  });
});

void it("frequencia_turma preserves the procedure values", async () => {
  const admin = session("SYSTEM_ADMIN");
  const result = await runCatalogKey(admin, { key: "frequencia_turma" });
  assert.equal(admin.calls.at(-1)?.path, "dashboard.weeklyAttendance");
  assert.deepEqual(result.status === "ok" && result.rows[0], {
    turma: "T1",
    semana: "2026-08-03",
    presencas: 8,
    marcacoes: 11,
  });
});

void it("frequencia_semanal preserves the procedure values", async () => {
  const admin = session("SYSTEM_ADMIN");
  const result = await runCatalogKey(admin, { key: "frequencia_semanal" });
  assert.equal(admin.calls.at(-1)?.path, "dashboard.pedagogicalIndicators");
  assert.deepEqual(result.status === "ok" && result.rows[0], {
    faixa_etaria: "Até 11 anos",
    semana: "2026-08-03",
    presencas: 7,
    marcacoes: 9,
  });
});

void it("composicao_saude preserves the procedure values", async () => {
  const admin = session("SYSTEM_ADMIN");
  const result = await runCatalogKey(admin, { key: "composicao_saude" });
  assert.equal(admin.calls.at(-1)?.path, "dashboard.pedagogicalIndicators");
  assert.deepEqual(result.status === "ok" && result.rows[0], {
    faixa_etaria: "Até 11 anos",
    componente: "attendance",
    valor: 88.123,
    peso: 40,
  });
});

void it("cobertura_indicadores preserves the procedure values", async () => {
  const admin = session("SYSTEM_ADMIN");
  const result = await runCatalogKey(admin, { key: "cobertura_indicadores" });
  assert.equal(admin.calls.at(-1)?.path, "dashboard.pedagogicalIndicators");
  assert.deepEqual(result.status === "ok" && result.rows[0], {
    faixa_etaria: "Até 11 anos",
    alunos: 12,
    com_chamada: 11,
    com_notas: 10,
    com_indice: 12,
    observados: 4,
  });
});

void it("retencao_semestral preserves the procedure values", async () => {
  const admin = session("SYSTEM_ADMIN");
  const result = await runCatalogKey(admin, { key: "retencao_semestral" });
  assert.equal(admin.calls.at(-1)?.path, "dashboard.pedagogicalRetention");
  assert.deepEqual(result.status === "ok" && result.rows[0], {
    escola: "Escola",
    anterior: "2026.1",
    ate: "2026-12-13",
    base: 0,
    transferencias: 1,
    nos_dois: 2,
    entradas: 3,
    saidas_novas: 4,
    apenas_origem: 5,
    saidas: 6,
    sem_confirmacao: 7,
    rescisoes: 8,
    vencimentos: 9,
    renovacoes: 10,
  });
});

void it("receita_anual preserves the procedure values", async () => {
  const admin = session("SYSTEM_ADMIN");
  const result = await runCatalogKey(admin, { key: "receita_anual" });
  assert.equal(admin.calls.at(-1)?.path, "finance.analytics");
  assert.deepEqual(result.status === "ok" && result.rows[0], {
    ano: 2026,
    posicao: "2026-12-13",
    previsto: 123.45,
    recebido: 98.76,
    ate_hoje: 110,
    liquidado: 95.01,
  });
});

void it("meios_pagamento preserves the procedure values", async () => {
  const admin = session("SYSTEM_ADMIN");
  const result = await runCatalogKey(admin, { key: "meios_pagamento" });
  assert.equal(admin.calls.at(-1)?.path, "finance.analytics");
  assert.deepEqual(result.status === "ok" && result.rows[0], {
    metodo: "Pix",
    recebido: 98.76,
    pagamentos: 4,
  });
});

void it("saldo_vencido preserves the procedure values", async () => {
  const admin = session("SYSTEM_ADMIN");
  const result = await runCatalogKey(admin, { key: "saldo_vencido" });
  assert.equal(admin.calls.at(-1)?.path, "finance.analytics");
  assert.deepEqual(result.status === "ok" && result.rows[0], {
    posicao: "2026-12-13",
    saldo: 22.22,
    pagadores: 2,
  });
});

void it("atraso_por_faixa preserves the procedure values", async () => {
  const admin = session("SYSTEM_ADMIN");
  const result = await runCatalogKey(admin, { key: "atraso_por_faixa" });
  assert.equal(admin.calls.at(-1)?.path, "finance.analytics");
  assert.deepEqual(result.status === "ok" && result.rows[0], {
    faixa: "1–30 dias",
    saldo: 22.22,
    parcelas: 3,
  });
});

void it("parcelas_vencidas preserves the procedure values", async () => {
  const admin = session("SYSTEM_ADMIN");
  const result = await runCatalogKey(admin, { key: "parcelas_vencidas" });
  assert.equal(admin.calls.at(-1)?.path, "finance.overdueList");
  assert.deepEqual(result.status === "ok" && result.rows[0], {
    pagador: "Ana",
    beneficiarios: "Lucas",
    vencimento: "2026-11-03",
    dias_atraso: 40,
    saldo: 9.99,
  });
});

void it("posicao_recebiveis preserves the procedure values", async () => {
  const admin = session("SYSTEM_ADMIN");
  const result = await runCatalogKey(admin, { key: "posicao_recebiveis" });
  assert.equal(admin.calls.at(-1)?.path, "finance.receivablesSnapshot");
  assert.deepEqual(result.status === "ok" && result.rows[0], {
    previsto: 10.01,
    recebido: 3.03,
    vencido: 6.07,
    dias_1_7: 2.02,
    dias_8_29: 1.03,
    dias_30_mais: 3.02,
  });
});

void it("conversao_leads preserves the procedure values", async () => {
  const admin = session("SYSTEM_ADMIN");
  const result = await runCatalogKey(admin, { key: "conversao_leads" });
  assert.equal(admin.calls.at(-1)?.path, "dashboard.leadPerformance");
  assert.deepEqual(result.status === "ok" && result.rows[0], {
    origem: null,
    responsavel: "Ana",
    leads: 11,
    matriculas: 3,
  });
});

void it("matriculas_leads preserves the procedure values", async () => {
  const admin = session("SYSTEM_ADMIN");
  const result = await runCatalogKey(admin, { key: "matriculas_leads" });
  assert.equal(admin.calls.at(-1)?.path, "dashboard.enrollmentProduction");
  assert.deepEqual(result.status === "ok" && result.rows[0], {
    mes: "2026-01",
    responsavel: "Pedro",
    matriculas: 2,
  });
});

void it("contratos_fechados preserves the procedure values", async () => {
  const admin = session("SYSTEM_ADMIN");
  const result = await runCatalogKey(admin, { key: "contratos_fechados" });
  assert.equal(admin.calls.at(-1)?.path, "finance.contractClosings");
  assert.deepEqual(result.status === "ok" && result.rows[0], {
    mes: "2026-01",
    contratos: 3,
    volume: 123.45,
    mensalidade: 41.15,
  });
});

void it("ocupacao_turmas preserves the procedure values", async () => {
  const admin = session("SYSTEM_ADMIN");
  const result = await runCatalogKey(admin, { key: "ocupacao_turmas" });
  assert.equal(admin.calls.at(-1)?.path, "dashboard.teachingActivity");
  assert.deepEqual(result.status === "ok" && result.rows[0], {
    turma: "A",
    ativos: 5,
    capacidade: 9,
    pendencias: 2,
    presencas: 15,
    marcacoes: 20,
  });
});

void it("fila_e_vagas preserves the procedure values", async () => {
  const admin = session("SYSTEM_ADMIN");
  const result = await runCatalogKey(admin, { key: "fila_e_vagas" });
  assert.equal(admin.calls.at(-1)?.path, "dashboard.placementDemand");
  assert.deepEqual(result.status === "ok" && result.rows[0], {
    semestre: "2084.1",
    estagio: "E1",
    formato: null,
    fila: 4,
    vagas: 0,
  });
});

void it("fila_e_vagas labels a queue without a registered semester", async () => {
  const { reads } = recordingReads({
    "dashboard.placementDemand": () => [
      { semesterName: null, stage: "E1", format: null, waiting: 1, seats: 0 },
    ],
  });
  const result = await runCatalogKey(sessionFor("SYSTEM_ADMIN", { client: "app", reads }), {
    key: "fila_e_vagas",
  });
  assert.equal(result.status === "ok" && result.rows[0]?.semestre, "Sem semestre cadastrado");
});

void it("perdas_periodo preserves the procedure values", async () => {
  const admin = session("SYSTEM_ADMIN");
  const result = await runCatalogKey(admin, { key: "perdas_periodo" });
  assert.equal(admin.calls.at(-1)?.path, "dashboard.schoolRetention");
  assert.deepEqual(result.status === "ok" && result.rows[0], {
    periodo: "2026.1",
    base: 7,
    perdas: 1,
  });
});

void it("continuidade_anual preserves the procedure values", async () => {
  const admin = session("SYSTEM_ADMIN");
  const result = await runCatalogKey(admin, { key: "continuidade_anual" });
  assert.equal(admin.calls.at(-1)?.path, "dashboard.schoolRetention");
  assert.deepEqual(result.status === "ok" && result.rows[0], {
    elegiveis: 4,
    matriculados: 3,
    recusas: 1,
    corte: "2026-12-13",
  });
});

void it("alunos_por_idade preserves the procedure values", async () => {
  const admin = session("SYSTEM_ADMIN");
  const result = await runCatalogKey(admin, { key: "alunos_por_idade" });
  assert.equal(admin.calls.at(-1)?.path, "dashboard.home");
  assert.deepEqual(result.status === "ok" && result.rows[0], {
    faixa_etaria: "Adultos",
    alunos: 7,
  });
});

void it("movimento_escolar preserves the procedure values", async () => {
  const admin = session("SYSTEM_ADMIN");
  const result = await runCatalogKey(admin, { key: "movimento_escolar" });
  assert.equal(admin.calls.at(-1)?.path, "dashboard.home");
  assert.deepEqual(result.status === "ok" && result.rows[0], {
    mes: "2026-12",
    cadastros: 3,
    entradas: 2,
    experiencias: 1,
    leads: 6,
    vinculados: 4,
  });
});

void it("pendencias_escola preserves the procedure values", async () => {
  const admin = session("SYSTEM_ADMIN");
  const result = await runCatalogKey(admin, { key: "pendencias_escola" });
  assert.equal(result.status, "ok");
  assert.deepEqual(result.model.rows, result.rows);
  assert.equal(admin.calls.at(-1)?.path, "dashboard.home");
  assert.deepEqual(result.status === "ok" && result.rows[0], {
    fila: "Aulas",
    casos: 3,
    historico: 1,
  });
});

void it("aulas_sem_registro preserves the procedure values", async () => {
  const admin = session("SYSTEM_ADMIN");
  const result = await runCatalogKey(admin, { key: "aulas_sem_registro" });
  assert.equal(admin.calls.at(-1)?.path, "dashboard.pendingLessonSummaries");
  assert.deepEqual(result.status === "ok" && result.rows[0], {
    professor: "Ana",
    total: 4,
    prioridade_alta: 3,
    prioridade_baixa: 1,
  });
});

void it("resumo_administrativo preserves the procedure values", async () => {
  const admin = session("SYSTEM_ADMIN");
  const result = await runCatalogKey(admin, { key: "resumo_administrativo" });
  assert.equal(admin.calls.at(-1)?.path, "dashboard.adminMetrics");
  assert.deepEqual(result.status === "ok" && result.rows[0], {
    ativos: 23,
    novos: 3,
    sem_chamada: 1,
  });
});

void it("uso_estagios preserves the procedure values", async () => {
  const admin = session("SYSTEM_ADMIN");
  const result = await runCatalogKey(admin, { key: "uso_estagios" });
  assert.equal(admin.calls.at(-1)?.path, "teachingPrograms.directory");
  assert.deepEqual(result.status === "ok" && result.rows[0], {
    trilha: "T",
    estagio: "E",
    turmas: 2,
    alunos: 10,
  });
});

void it("horas_programadas preserves the procedure values", async () => {
  const admin = session("SYSTEM_ADMIN");
  const result = await runCatalogKey(admin, { key: "horas_programadas" });
  assert.equal(admin.calls.at(-1)?.path, "teachingPrograms.directory");
  assert.deepEqual(result.status === "ok" && result.rows[0], {
    trilha: "T",
    estagio: "E",
    modalidade: "REGULAR",
    minutos_semanais: 120,
    horas: 44,
  });
});

void it("propostas_semestre preserves the procedure values", async () => {
  const admin = session("SYSTEM_ADMIN");
  const result = await runCatalogKey(admin, { key: "propostas_semestre" });
  assert.equal(admin.calls.at(-1)?.path, "semesterOrganization.detail");
  assert.deepEqual(result.status === "ok" && result.rows[0], { propostos: 8, cadastrados: 11 });
});

void it("vagas_turmas preserves the procedure values", async () => {
  const admin = session("SYSTEM_ADMIN");
  const result = await runCatalogKey(admin, { key: "vagas_turmas" });
  assert.equal(admin.calls.at(-1)?.path, "classes.list");
  assert.deepEqual(result.status === "ok" && result.rows[0], {
    turma: "T1",
    capacidade: 10,
    ocupadas: 6,
  });
});

void it("indicadores_docente preserves the procedure values", async () => {
  const admin = session("SYSTEM_ADMIN");
  const result = await runCatalogKey(admin, {
    key: "indicadores_docente",
    input: { filters: { professor: "00000000-0000-0000-0000-000000640002" } },
  });
  assert.equal(admin.calls.at(-1)?.path, "teachers.metrics");
  assert.deepEqual(result.status === "ok" && result.rows[0], {
    inicio: "2026-02-01",
    fim: "2026-12-13",
    alunos: 12,
    avaliados: 10,
    notas: 34,
    media: 82.123,
    saude: 76.112,
    minutos_ausentes: 30,
    chamadas: 8,
    confirmadas: 7,
  });
});

void it("uses the retention teacher filter and the renewal cutoff together", async () => {
  const admin = session("ADMIN", "chat");
  const result = await runCatalogKey(admin, {
    key: "retencao_semestral",
    input: { filters: { professor: "Ana", ate: "2026-10-01", faixa_etaria: "Até 11 anos" } },
  });
  assert.equal(result.status, "ok");
  assert.deepEqual(admin.calls.at(-1)?.input, {
    periodId: "00000000-0000-0000-0000-00000000d002",
    teacherIds: ["00000000-0000-0000-0000-000000640002"],
    ageBand: "Até 11 anos",
    through: "2026-10-01",
    group: "school",
  });
});
void it("never widens an unmatched retention filter to the whole school", async () => {
  const admin = session("ADMIN");
  const result = await runCatalogKey(admin, {
    key: "retencao_semestral",
    input: { filters: { professor: "Desconhecido" } },
  });
  assert.equal(result.status, "invalid");
  assert.equal(admin.calls.at(-1)?.path, "dashboard.pedagogicalRetentionTeachers");
});
void it("keeps both payer and student names out of the model", async () => {
  const result = await runCatalogKey(session("COORDINATOR", "chat"), { key: "parcelas_vencidas" });
  assert.equal(result.status, "ok");
  assert.equal(result.status === "ok" && /Ana|Lucas/u.test(JSON.stringify(result.model)), false);
});
void it("forwards the quarter of lead creation, independently of the enrollment date", async () => {
  const admin = session("SYSTEM_ADMIN");
  const result = await runCatalogKey(admin, {
    key: "conversao_leads",
    input: { filters: { ano: "2025", trimestre: "3" } },
  });
  assert.equal(result.status, "ok");
  assert.deepEqual(admin.calls, [
    { path: "dashboard.leadPerformance", input: { year: 2025, quarter: 3 } },
  ]);
});

void it("recebiveis_pagador preserves the procedure values", async () => {
  const admin = session("SYSTEM_ADMIN");
  const result = await runCatalogKey(admin, { key: "recebiveis_pagador" });
  assert.equal(admin.calls.at(-1)?.path, "finance.installments");
  assert.deepEqual(result.status === "ok" && result.rows[0], {
    pagador: "Ana",
    beneficiarios: "Bia",
    parcelas: 4,
    pago: 12.34,
    saldo: 43.21,
    maior_atraso: 15,
  });
});

void it("carga_docente preserves the procedure values", async () => {
  const admin = session("SYSTEM_ADMIN");
  const result = await runCatalogKey(admin, { key: "carga_docente" });
  assert.equal(admin.calls.at(-1)?.path, "teachers.list");
  assert.deepEqual(result.status === "ok" && result.rows[0], {
    docente: "Ana",
    turmas: 1,
    aulas_previstas: 120,
    aulas_dadas: 60,
    atendimentos_previstos: 45,
    atendimentos_realizados: 30,
  });
});

void it("pagamento_contratos preserves the procedure values", async () => {
  const admin = session("SYSTEM_ADMIN");
  const result = await runCatalogKey(admin, { key: "pagamento_contratos" });
  assert.equal(admin.calls.at(-1)?.path, "finance.listContracts");
  assert.deepEqual(result.status === "ok" && result.rows[0], {
    aluno: "Leo",
    pagador: "Ana",
    inicio: "2026-02-01",
    fim: "2026-06-30",
    parcelas: 5,
    pagas: 2,
    dispensadas: 1,
    canceladas: 0,
  });
});

void it("medias_turma preserves the procedure values", async () => {
  const admin = session("SYSTEM_ADMIN");
  const result = await runCatalogKey(admin, {
    key: "medias_turma",
    input: { filters: { turma: "T1" } },
  });
  assert.equal(admin.calls.at(-1)?.path, "classes.rosterAverages");
  assert.deepEqual(result.status === "ok" && result.rows[0], {
    turma: "T1",
    frequencia_media: 77.123,
    saude_media: 80.1,
    com_frequencia: 9,
    com_saude: 7,
  });
});

void it("shares the overdue balance even for a single payer", async () => {
  for (const overduePayers of [1, 4]) {
    const { reads } = recordingReads({
      ...CANNED,
      "finance.analytics": () => ({ asOf: "2026-12-13", overdueCents: 2222, overduePayers }),
    });
    const result = await runCatalogKey(sessionFor("ADMIN", { client: "chat", reads }), {
      key: "saldo_vencido",
    });
    assert.equal(result.status, "ok");
    if (result.status !== "ok") return;
    const balance = result.model.columns.find((column) => column.label === "Saldo");
    assert.ok(balance);
    assert.deepEqual(result.model.rows, result.rows);
    assert.equal(balance.sum, 22.22);
    assert.equal(balance.min, 22.22);
  }
});

void it("shares school snapshots and small groups", async () => {
  for (const key of ["posicao_recebiveis", "atraso_por_faixa", "receita_anual"]) {
    const result = await runCatalogKey(session("ADMIN", "chat"), { key });
    assert.equal(result.status, "ok");
    if (result.status !== "ok") return;
    assert.deepEqual(result.model.rows, result.rows);
  }
});

void it("limits expense rows after shares and keeps suppliers out of the model", async () => {
  const { reads } = recordingReads({
    "finance.expenseCategories": () => [
      { category: "Livros", dueCents: 300, share: 75 },
      { category: "Sem categoria", dueCents: 100, share: 25 },
    ],
    "finance.largestExpenses": () => [
      { category: "Livros", supplier: "Fornecedor Teste", dueCents: 300 },
    ],
    "finance.payablesPosition": () => [{ band: "Em aberto", openCents: 125 }],
  });
  const owner = sessionFor("SYSTEM_ADMIN", { client: "app", reads });
  for (const [key, expected] of [
    ["despesas_por_categoria", { categoria: "Livros", previsto: 3, participacao: 75 }],
    ["maiores_despesas", { categoria: "Livros", fornecedor: "Fornecedor Teste", previsto: 3 }],
    ["posicao_a_pagar", { faixa: "Em aberto", saldo: 1.25 }],
  ] as const) {
    const result = await runCatalogKey(owner, { key, input: { limit: 1 } });
    assert.equal(result.status, "ok");
    if (result.status !== "ok") return;
    assert.deepEqual(result.rows, [expected]);
    assert.deepEqual(result.model.rows, key === "posicao_a_pagar" ? result.rows : undefined);
    assert.ok(!JSON.stringify(result.model).includes("Fornecedor Teste"));
  }
});

function expenseMonths(year: string | number | undefined): object {
  return ["01", "12"].map((number) => ({
    month: `${year}-${number}`,
    dueCents: 105,
    paidCents: 75,
    receivedCents: 300,
  }));
}
void it("projects school totals in reais across the year boundary", async () => {
  const { reads } = recordingReads({
    "finance.expenseMonths": (input) => expenseMonths(input?.year),
    "finance.expenseRevenue": (input) => expenseMonths(input?.year),
  });
  for (const [key, amounts] of [
    ["despesas_mensais", { previsto: 1.05, pago: 0.75 }],
    ["despesas_e_receita", { pago: 0.75, recebido: 3 }],
  ] as const) {
    const result = await runCatalogKey(sessionFor("SYSTEM_ADMIN", { client: "app", reads }), {
      key,
      input: { period: { from: "2025-12", to: "2026-01" } },
    });
    assert.equal(result.status, "ok");
    if (result.status !== "ok") return;
    assert.deepEqual(
      result.rows,
      ["2025-12", "2026-01"].map((mes) => ({ mes, ...amounts })),
    );
    assert.deepEqual(result.model.rows, result.rows);
  }
});
