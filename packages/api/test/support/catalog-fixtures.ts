import type { ApiClient } from "@lazuli/auth/capabilities";

import { catalogSession } from "../../src/catalog/client.js";
import { defineCatalogItem, type CatalogItem, type Row } from "../../src/catalog/definition.js";
import { CATALOG_ITEMS } from "../../src/catalog/registry.js";
import type { CatalogSession } from "../../src/catalog/run.js";
import { identity, unreachableDatabase, type Profile } from "./catalog-probes.js";

/** A fixed instant: 13/12/2026 at noon in São Paulo. */
export const NOW = new Date("2026-12-13T15:00:00.000Z");

/**
 * A session as the catalog builds it for `profile` through `client`, reading through the real
 * read procedures over a database that can never answer, with test items appended to the registry.
 */
export function sessionFor(
  profile: Profile,
  {
    client,
    ...overrides
  }: { client: ApiClient } & Partial<
    Pick<CatalogSession, "items" | "offersPendingItems" | "reads">
  >,
): CatalogSession {
  const base = catalogSession(
    { db: unreachableDatabase, staffUser: identity(profile), now: NOW },
    client,
  );
  return { ...base, items: [...CATALOG_ITEMS, ...FIXTURE_ITEMS], ...overrides };
}

const PEOPLE: readonly Row[] = [
  { aluno: "Ana Souza", turma: "E1", frequencia_pct: 90, valor: 300 },
  { aluno: "Bruno Lima", turma: "E1", frequencia_pct: 70, valor: 0 },
  { aluno: "Ana Paula Reis", turma: "F2", frequencia_pct: 85, valor: 120 },
];

function folded(text: string): string {
  return text
    .normalize("NFD")
    .replaceAll(/\p{Diacritic}/gu, "")
    .toLowerCase();
}

/** A person-level item: one row per student unless grouped; free-text filter on the name. */
export const personLevelItem: CatalogItem = defineCatalogItem({
  key: "teste_alunos",
  title: "Alunos (teste)",
  description: "Item de teste com uma linha por aluno.",
  provenance: { kind: "new-validated", validatedBy: "teste", validatedOn: "2026-12-13" },
  requires: [],
  period: "none",
  dimensions: {
    aluno: { label: "Aluno", type: "text", identifiesPerson: true },
    turma: { label: "Turma", type: "category", source: "controlled" },
  },
  groupBy: { default: [], min: 0, max: 1 },
  filters: {
    aluno: { label: "Nome do aluno, ou parte dele" },
    situacao: {
      label: "Situação financeira",
      values: ["em_dia", "em_atraso"],
      requires: ["contracts-receivables"],
    },
  },
  measures: {
    frequencia_pct: {
      label: "Frequência",
      humanDescription: "Frequência no período.",
      type: "percent",
    },
    valor: {
      label: "Valor em atraso",
      humanDescription: "Valor em atraso no período.",
      type: "money",
      requires: ["contracts-receivables"],
    },
  },
  export: {},
  run: (request) => {
    const name = request.filters.aluno;
    const rows = PEOPLE.filter(
      (row) => name === undefined || folded(String(row.aluno)).includes(folded(name)),
    );
    if (request.groupBy[0] !== "turma") return Promise.resolve({ rows, period: { kind: "none" } });
    const classes = [...new Set(rows.map((row) => String(row.turma)))];
    return Promise.resolve({
      rows: classes.map((turma) => {
        const members = rows.filter((row) => row.turma === turma);
        return {
          turma,
          frequencia_pct:
            members.reduce((sum, row) => sum + Number(row.frequencia_pct), 0) / members.length,
          valor: members.reduce((sum, row) => sum + Number(row.valor), 0),
        };
      }),
      period: { kind: "none" },
    });
  },
});

/** A new, unvalidated item. */
export const pendingItem: CatalogItem = defineCatalogItem({
  key: "teste_pendente",
  title: "Pendente (teste)",
  description: "Item de teste ainda não validado.",
  provenance: { kind: "new-pending" },
  requires: [],
  period: "none",
  dimensions: { turma: { label: "Turma", type: "category", source: "controlled" } },
  groupBy: { default: ["turma"], min: 1, max: 1 },
  filters: {},
  measures: { alunos: { label: "Alunos", humanDescription: "Alunos no período.", type: "number" } },
  export: {},
  run: () => Promise.resolve({ rows: [{ turma: "E1", alunos: 3 }], period: { kind: "none" } }),
});

/** An item of staff records, which the chat never carries. */
export const staffRecordsItem: CatalogItem = defineCatalogItem({
  key: "teste_colaboradores",
  title: "Colaboradores (teste)",
  description: "Item de teste de cadastro de colaboradores.",
  provenance: { kind: "new-validated", validatedBy: "teste", validatedOn: "2026-12-13" },
  requires: ["staff-records"],
  period: "none",
  dimensions: { cargo: { label: "Cargo", type: "category", source: "controlled" } },
  groupBy: { default: ["cargo"], min: 1, max: 1 },
  filters: {},
  measures: {
    pessoas: { label: "Pessoas", humanDescription: "Pessoas no período.", type: "number" },
  },
  export: {},
  run: () =>
    Promise.resolve({ rows: [{ cargo: "Professor", pessoas: 4 }], period: { kind: "none" } }),
});

export const FIXTURE_ITEMS: readonly CatalogItem[] = [
  personLevelItem,
  pendingItem,
  staffRecordsItem,
];
