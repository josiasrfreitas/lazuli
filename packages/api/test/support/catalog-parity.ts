import type { createCaller } from "@lazuli/api";

import type { JsonValue, Row } from "../../src/catalog/definition.js";

type AppCaller = ReturnType<typeof createCaller>;

/**
 * One parity case: the item's input, and the rows the mirrored read gives for the same question,
 * mapped field by field from the procedure's own output as the existing screen shows it.
 */
export type ParityCase = {
  name: string;
  input: JsonValue;
  expected: (caller: AppCaller) => Promise<Row[]>;
};

const PARITY_TEACHER = "00000000-0000-0000-0000-000000640002";
const CENTS = 100;

/** The semester and year `catalog-parity.integration.test.ts` seeds. */
export const PARITY_SEMESTER = "Paridade do Catálogo 2084.1";
export const PARITY_YEAR = 2084;

async function semesterId(caller: AppCaller): Promise<string> {
  const { periods } = await caller.dashboard.pedagogicalPeriods();
  return periods.find((period) => period.period === PARITY_SEMESTER)!.id;
}

async function indicators(
  caller: AppCaller,
  dimension: "faixa_etaria" | "professor",
): Promise<Row[]> {
  const { groups } = await caller.dashboard.pedagogicalIndicators({
    periodId: await semesterId(caller),
    group: dimension === "professor" ? "teacher" : "age",
  });
  return groups.map((group) => ({
    [dimension]: group.label,
    alunos: group.base,
    frequencia_pct: group.attendance.value,
    nota_media: group.grades.value,
    saude_media: group.score.value,
    ocorrencias: group.occurrences.value,
  }));
}

/**
 * Every `mirrors` item needs at least one case here; `catalog-structure.unit.test.ts` fails
 * otherwise, and `catalog-parity.integration.test.ts` runs them on seeded data.
 */
export const PARITY_CASES: Readonly<Record<string, readonly ParityCase[]>> = {
  indicadores_pedagogicos: [
    {
      name: "by age band",
      input: { period: { semester: PARITY_SEMESTER } },
      expected: (caller) => indicators(caller, "faixa_etaria"),
    },
    {
      name: "by teacher",
      input: { period: { semester: PARITY_SEMESTER }, groupBy: ["professor"] },
      expected: (caller) => indicators(caller, "professor"),
    },
  ],
  receita_mensal: [
    {
      name: "the whole year",
      input: { period: { from: `${PARITY_YEAR}-01`, to: `${PARITY_YEAR}-12` } },
      expected: async (caller) => {
        const analytics = await caller.finance.analytics({ year: PARITY_YEAR });
        return analytics.months.map((month) => ({
          mes: month.month,
          previsto: month.expectedCents / CENTS,
          recebido: month.receivedCents / CENTS,
          em_aberto: month.balanceCents / CENTS,
        }));
      },
    },
  ],
  demanda_por_estagio: [
    {
      name: "semestre selecionado",
      input: { period: { semester: PARITY_SEMESTER } },
      expected: async (caller) => {
        const result = await caller.dashboard.pedagogicalDemand({
          periodId: await semesterId(caller),
        });
        return result.rows.map((stage) => ({
          estagio: stage.label,
          fila_regular: stage.waiting,
          nao_informada: stage.unspecified,
          entradas_ppt: stage.ppt,
        }));
      },
    },
  ],
  frequencia_turma: [
    {
      name: "ano selecionado",
      input: { filters: { ano: String(PARITY_YEAR) } },
      expected: async (caller) => {
        const result = await caller.dashboard.weeklyAttendance({ year: PARITY_YEAR });
        return result.map((week) => ({
          turma: week.className,
          semana: week.week,
          presencas: week.present,
          marcacoes: week.marked,
        }));
      },
    },
  ],
  frequencia_semanal: [
    {
      name: "semestre selecionado",
      input: { period: { semester: PARITY_SEMESTER } },
      expected: async (caller) => {
        const { groups, weekly } = await caller.dashboard.pedagogicalIndicators({
          periodId: await semesterId(caller),
          group: "age",
        });
        return weekly.map((week) => ({
          faixa_etaria: groups.find((group) => group.id === week.groupId)!.label,
          semana: week.week,
          presencas: week.present,
          marcacoes: week.marked,
        }));
      },
    },
  ],
  composicao_saude: [
    {
      name: "semestre selecionado",
      input: { period: { semester: PARITY_SEMESTER } },
      expected: async (caller) => {
        const { groups } = await caller.dashboard.pedagogicalIndicators({
          periodId: await semesterId(caller),
          group: "age",
        });
        return groups.flatMap((group) =>
          group.components.map((component) => ({
            faixa_etaria: group.label,
            componente: component.key,
            valor: component.value,
            peso: component.weight,
          })),
        );
      },
    },
  ],
  cobertura_indicadores: [
    {
      name: "semestre selecionado",
      input: { period: { semester: PARITY_SEMESTER } },
      expected: async (caller) => {
        const { groups } = await caller.dashboard.pedagogicalIndicators({
          periodId: await semesterId(caller),
          group: "age",
        });
        return groups.map((group) => ({
          faixa_etaria: group.label,
          alunos: group.base,
          com_chamada: group.attendance.covered,
          com_notas: group.grades.covered,
          com_indice: group.score.covered,
          observados: group.occurrences.covered,
        }));
      },
    },
  ],
  retencao_semestral: [
    {
      name: "semestre selecionado",
      input: { period: { semester: PARITY_SEMESTER } },
      expected: async (caller) => {
        const result = await caller.dashboard.pedagogicalRetention({
          periodId: await semesterId(caller),
          group: "school",
        });
        return result.rows.map((turn) => ({
          escola: turn.label,
          anterior: turn.previous,
          ate: result.cutoff,
          base: turn.base,
          transferencias: turn.transferred,
          nos_dois: turn.both,
          entradas: turn.entrants,
          saidas_novas: turn.entrantExits,
          apenas_origem: turn.originOnly,
          saidas: turn.exited,
          sem_confirmacao: turn.pending,
          rescisoes: turn.terminated,
          vencimentos: turn.due,
          renovacoes: turn.renewed,
        }));
      },
    },
  ],
  receita_anual: [
    {
      name: "ano selecionado",
      input: { filters: { ano: String(PARITY_YEAR) } },
      expected: async (caller) => {
        const report = await caller.finance.analytics({ year: PARITY_YEAR });
        return [
          {
            ano: report.year,
            posicao: report.asOf,
            previsto: report.expectedCents / CENTS,
            recebido: report.receivedCents / CENTS,
            ate_hoje: report.maturedCents / CENTS,
            liquidado: report.settledMaturedCents / CENTS,
          },
        ];
      },
    },
  ],
  meios_pagamento: [
    {
      name: "ano selecionado",
      input: { filters: { ano: String(PARITY_YEAR) } },
      expected: async (caller) => {
        const report = await caller.finance.analytics({ year: PARITY_YEAR });
        return report.methods.map((method) => ({
          metodo: method.label,
          recebido: method.receivedCents / CENTS,
          pagamentos: method.count,
        }));
      },
    },
  ],
  saldo_vencido: [
    {
      name: "posição atual",
      input: {},
      expected: async (caller) => {
        const report = await caller.finance.analytics({ year: 2085 });
        return [
          {
            posicao: report.asOf,
            saldo: report.overdueCents / CENTS,
            pagadores: report.overduePayers,
          },
        ];
      },
    },
  ],
  atraso_por_faixa: [
    {
      name: "posição atual",
      input: {},
      expected: async (caller) => {
        const report = await caller.finance.analytics({ year: 2085 });
        return report.aging.map((age) => ({
          faixa: age.label,
          saldo: age.balanceCents / CENTS,
          parcelas: age.count,
        }));
      },
    },
  ],
  parcelas_vencidas: [
    {
      name: "posição atual",
      input: {},
      expected: async (caller) => {
        const result = await caller.finance.overdueList();
        return result.rows.map((installment) => ({
          pagador: installment.payer.name,
          beneficiarios: installment.beneficiaries.map((student) => student.fullName).join(", "),
          vencimento: installment.dueDate,
          dias_atraso: installment.ledger.overdueDays,
          saldo: installment.ledger.collectibleRemainingCents / CENTS,
        }));
      },
    },
  ],
  posicao_recebiveis: [
    {
      name: "posição atual",
      input: {},
      expected: async (caller) => {
        const { expectedThisMonthCents, receivedThisMonthCents, overdueCents, ageBuckets } =
          await caller.finance.receivablesSnapshot();
        return [
          {
            previsto: expectedThisMonthCents / CENTS,
            recebido: receivedThisMonthCents / CENTS,
            vencido: overdueCents / CENTS,
            dias_1_7: ageBuckets.days1To7Cents / CENTS,
            dias_8_29: ageBuckets.days8To30Cents / CENTS,
            dias_30_mais: ageBuckets.days30PlusCents / CENTS,
          },
        ];
      },
    },
  ],
  conversao_leads: [
    {
      name: "ano selecionado",
      input: { filters: { ano: String(PARITY_YEAR) } },
      expected: async (caller) => {
        const result = await caller.dashboard.leadPerformance({ year: PARITY_YEAR });
        return result.map((record) => ({
          origem: record.source,
          responsavel: record.owner,
          leads: record.leads,
          matriculas: record.enrolled,
        }));
      },
    },
  ],
  matriculas_leads: [
    {
      name: "ano selecionado",
      input: { filters: { ano: String(PARITY_YEAR) } },
      expected: async (caller) => {
        const result = await caller.dashboard.enrollmentProduction({ year: PARITY_YEAR });
        return result.map((record) => ({
          mes: record.month,
          responsavel: record.owner,
          matriculas: record.count,
        }));
      },
    },
  ],
  contratos_fechados: [
    {
      name: "ano selecionado",
      input: { filters: { ano: String(PARITY_YEAR) } },
      expected: async (caller) => {
        const result = await caller.finance.contractClosings({ year: PARITY_YEAR });
        return result.months.map((record) => ({
          mes: record.month,
          contratos: record.count,
          volume: record.projectedCents / CENTS,
          mensalidade: record.monthlyEquivalentCents / CENTS,
        }));
      },
    },
  ],
  ocupacao_turmas: [
    {
      name: "ano selecionado",
      input: { filters: { ano: String(PARITY_YEAR) } },
      expected: async (caller) => {
        const result = await caller.dashboard.teachingActivity({ year: PARITY_YEAR });
        return result.map((record) => ({
          turma: record.name,
          ativos: record.active,
          capacidade: record.capacity,
          pendencias: record.pending,
          presencas: record.present,
          marcacoes: record.marked,
        }));
      },
    },
  ],
  fila_e_vagas: [
    {
      name: "posição atual",
      input: {},
      expected: async (caller) => {
        const result = await caller.dashboard.placementDemand();
        return result.map((record) => ({
          semestre: record.semesterName ?? "Sem semestre cadastrado",
          estagio: record.stage,
          formato: record.format,
          fila: record.waiting,
          vagas: record.seats,
        }));
      },
    },
  ],
  perdas_periodo: [
    {
      name: "ano selecionado",
      input: { filters: { ano: String(PARITY_YEAR) } },
      expected: async (caller) => {
        const result = await caller.dashboard.schoolRetention({ year: PARITY_YEAR });
        return result.periods.map((record) => ({
          periodo: record.name,
          base: record.base,
          perdas: record.lost,
        }));
      },
    },
  ],
  continuidade_anual: [
    {
      name: "ano selecionado",
      input: { filters: { ano: String(PARITY_YEAR) } },
      expected: async (caller) => {
        const data = await caller.dashboard.schoolRetention({ year: PARITY_YEAR });
        return [
          {
            elegiveis: data.renewal.eligible,
            matriculados: data.renewal.enrolled,
            recusas: data.renewal.declined,
            corte: data.cutoff,
          },
        ];
      },
    },
  ],
  alunos_por_idade: [
    {
      name: "posição atual",
      input: {},
      expected: async (caller) => {
        const result = await caller.dashboard.home();
        return result.studentAges.map((record) => ({
          faixa_etaria: record.label,
          alunos: record.count,
        }));
      },
    },
  ],
  movimento_escolar: [
    {
      name: "mês de cadastro",
      input: { filters: { mes: "2084-03" } },
      expected: async (caller) => {
        const data = await caller.dashboard.home({ month: "2084-03" });
        return [
          {
            mes: data.school.month,
            cadastros: data.school.students.value,
            entradas: data.school.enrollments.value,
            experiencias: data.school.trials.value,
            leads: data.leadConversion.leads,
            vinculados: data.leadConversion.converted,
          },
        ];
      },
    },
  ],
  pendencias_escola: [
    {
      name: "posição atual",
      input: {},
      expected: async (caller) => {
        const home = await caller.dashboard.home();
        return home.groups.flatMap((entry) =>
          entry.area === "finance"
            ? []
            : [{ fila: entry.title, casos: entry.total, historico: entry.historyTotal ?? null }],
        );
      },
    },
  ],
  aulas_sem_registro: [
    {
      name: "posição atual",
      input: {},
      expected: async (caller) => {
        const result = await caller.dashboard.pendingLessonSummaries();
        return result.map((record) => ({
          professor: record.teacherName,
          total: record.total,
          prioridade_alta: record.high,
          prioridade_baixa: record.low,
        }));
      },
    },
  ],
  resumo_administrativo: [
    {
      name: "posição atual",
      input: {},
      expected: async (caller) => {
        const metrics = await caller.dashboard.adminMetrics();
        return [
          {
            ativos: metrics.activeStudents.total,
            novos: metrics.activeStudents.newThisMonth,
            sem_chamada: metrics.operationalWarnings.totalUntakenSessions,
          },
        ];
      },
    },
  ],
  uso_estagios: [
    {
      name: "posição atual",
      input: {},
      expected: async (caller) => {
        const directory = await caller.teachingPrograms.directory();
        return directory.tracks.flatMap(({ name, stages }) =>
          stages.map((stage) => ({
            trilha: name,
            estagio: stage.name,
            turmas: stage.classCount,
            alunos: stage.studentCount,
          })),
        );
      },
    },
  ],
  horas_programadas: [
    {
      name: "posição atual",
      input: {},
      expected: async (caller) => {
        const directory = await caller.teachingPrograms.directory();
        const rows: Row[] = [];
        for (const track of directory.tracks)
          for (const stage of track.stages)
            for (const entry of stage.teachingPrograms)
              rows.push({
                trilha: track.name,
                estagio: stage.name,
                modalidade: entry.scheduleType,
                minutos_semanais: entry.modality.weeklyMinutes,
                horas: entry._count.teachingHours,
              });
        return rows;
      },
    },
  ],
  propostas_semestre: [
    {
      name: "semestre selecionado",
      input: { period: { semester: PARITY_SEMESTER } },
      expected: async (caller) => {
        const view = await caller.semesterOrganization.detail({
          semesterId: await semesterId(caller),
        });
        return [{ propostos: view.studentsProposed, cadastrados: view.studentsTotal }];
      },
    },
  ],
  vagas_turmas: [
    {
      name: "semestre selecionado",
      input: { period: { semester: PARITY_SEMESTER } },
      expected: async (caller) => {
        const result = await caller.classes.list({
          semesterIds: [await semesterId(caller)],
          page: 1,
          pageSize: 100,
        });
        return result.rows.map((group) => ({
          turma: group.portalClassName,
          capacidade: group.capacity,
          ocupadas: group.occupancy,
        }));
      },
    },
  ],
  indicadores_docente: [
    {
      name: "posição atual",
      input: { filters: { professor: PARITY_TEACHER } },
      expected: async (caller) => {
        const teacher = await caller.teachers.metrics({ id: PARITY_TEACHER });
        return [
          {
            inicio: teacher.from,
            fim: teacher.through,
            alunos: teacher.studentCount,
            avaliados: teacher.assessedStudents,
            notas: teacher.gradeCount,
            media: teacher.grades,
            saude: teacher.score,
            minutos_ausentes: teacher.attendance.absentMinutes,
            chamadas: teacher.calls.due,
            confirmadas: teacher.calls.confirmed,
          },
        ];
      },
    },
  ],
  recebiveis_pagador: [
    {
      name: "posição atual",
      input: {},
      expected: async (caller) => {
        const data = await caller.finance.installments({ view: "grouped", page: 1 });
        if (data.view !== "grouped") throw new Error("expected groups");
        return data.groups.map((entry) => ({
          pagador: entry.payer.name,
          beneficiarios: entry.beneficiaries.map((student) => student.fullName).join(", "),
          parcelas: entry.installmentCount,
          pago: entry.paidAmountCents / CENTS,
          saldo: entry.collectibleBalanceCents / CENTS,
          maior_atraso: entry.maxOverdueDays,
        }));
      },
    },
  ],
  carga_docente: [
    {
      name: "posição atual",
      input: {},
      expected: async (caller) => {
        const list = await caller.teachers.list({ page: 1 });
        return list.rows.map((row) => ({
          docente: row.name,
          turmas: row.classCount,
          aulas_previstas: row.monthlyHours.plannedMinutes,
          aulas_dadas: row.monthlyHours.completedMinutes,
          atendimentos_previstos: row.appointmentHours.plannedMinutes,
          atendimentos_realizados: row.appointmentHours.completedMinutes,
        }));
      },
    },
  ],
  pagamento_contratos: [
    {
      name: "posição atual",
      input: {},
      expected: async (caller) => {
        const contracts = await caller.finance.listContracts({ page: 1 });
        return contracts.rows.map(({ student, payer, startsOn, endsOn, paymentProgress }) => ({
          aluno: student.fullName,
          pagador: payer.name,
          inicio: startsOn,
          fim: endsOn,
          parcelas: paymentProgress.total,
          pagas: paymentProgress.paid,
          dispensadas: paymentProgress.waived,
          canceladas: paymentProgress.cancelled,
        }));
      },
    },
  ],
  medias_turma: [
    {
      name: "turma selecionada",
      input: { filters: { turma: "GRE-64 Dashboard Portal PAR-A" } },
      expected: async (caller) => {
        const result = await caller.classes.list({ semesterIds: [await semesterId(caller)] });
        const group = result.rows.find((row) => row.portalClassName.endsWith("PAR-A"))!;
        const averages = await caller.classes.rosterAverages({ id: group.id });
        return [
          {
            turma: group.portalClassName,
            frequencia_media: averages.attendance.average,
            saude_media: averages.score.average,
            com_frequencia: averages.attendance.count,
            com_saude: averages.score.count,
          },
        ];
      },
    },
  ],
};
