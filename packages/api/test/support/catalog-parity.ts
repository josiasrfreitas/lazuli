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
};
