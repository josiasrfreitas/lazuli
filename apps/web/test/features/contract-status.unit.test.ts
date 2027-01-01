import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { getQueryKey } from "@trpc/react-query";
import { createTRPCClient, trpc } from "../../src/lib/trpc.js";
import { ContractsTable } from "../../src/features/contracts/contracts-table.js";
import {
  contractListInput,
  type ContractFilters,
} from "../../src/features/contracts/contract-filters.js";
import copyPt from "../../src/i18n/pt.js";

import assert from "node:assert/strict";
import { it } from "node:test";
import * as React from "react";
import { SearchParamsContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime.js";
import { renderToStaticMarkup } from "react-dom/server";

import { ContractGroup } from "../../src/features/contracts/contract-record.js";
import type { ContractRow } from "../../src/features/contracts/contracts-table.js";

(globalThis as typeof globalThis & { React: typeof React }).React = React;

const ROOM = {
  id: "stay",
  classId: "room",
  name: "E1-TER/QUI-14:00",
  from: "2026-03-15",
  to: null,
};
const ENROLLMENT = {
  id: "registration",
  start: "2026-03-15",
  end: "2027-03-15",
  endedOn: null,
  agreed: true,
  classes: [ROOM],
  semesters: ["2026.1"],
};
const BOOK = { enrollmentId: "stay", name: "Livro 2", code: "E2", stageId: "stage" };
const row = (patch: Partial<ContractRow> = {}): ContractRow =>
  ({
    id: "contract",
    student: {
      id: "student",
      fullName: "Aluna Inventada",
      placements: [{ stageCode: "E1", classCode: "E1A", description: "Marina S. · E1" }],
    },
    enrollment: ENROLLMENT,
    startsOn: "2026-03-15",
    endsOn: "2027-03-15",
    status: "EM_DIA",
    serviceStatus: "ACTIVE",
    installmentCount: 12,
    uniformInstallmentAmountCents: 30_000,
    scholarshipPct: 0,
    materials: [],
    materialOutlook: [{ ...BOOK, status: "ACQUIRED" }],
    ...patch,
  }) as ContractRow;
type Shown = { text: string; links: string[] };
function show(rows: ContractRow[], followUp = false): Shown {
  const markup = renderToStaticMarkup(
    React.createElement(
      SearchParamsContext.Provider,
      { value: new URLSearchParams("situacao=EM_DIA") },
      React.createElement(ContractGroup, { rows, followUp }),
    ),
  );
  return {
    text: markup
      .replaceAll(/<[^>]*>/gu, "|")
      .replaceAll(/\|+/gu, "|")
      .replaceAll("\u00A0", " "),
    links: [...markup.matchAll(/href="([^"]*)"/gu)].map(([, href]) =>
      decodeURIComponent(href!.replaceAll("&amp;", "&")),
    ),
  };
}

void it("tells the enrollment, its class and its plan, and says nothing is missing when it is so", () => {
  const { text, links } = show([row()]);
  assert.match(text, /Marina S\. · E1/u);
  assert.match(text, /\|Matrícula 2026\.1\|15\/03\/2026 a 15\/03\/2027\|/u);
  assert.match(text, /\|E1-TER\/QUI-14:00\|/u);
  assert.match(text, /12 × R\$ 300,00\|Em dia\|/u);
  assert.doesNotMatch(text, /O que falta|Livro/u);
  assert.deepEqual(links, [
    "/alunos/student?secao=financeiro&matricula=registration&voltar=/contratos?situacao=EM_DIA",
    "/alunos/student?secao=financeiro&matricula=registration&material=vender&voltar=/contratos?situacao=EM_DIA",
  ]);
});

void it("puts beside what is missing the way out of it", () => {
  const { text, links } = show([
    row({
      enrollment: { ...ENROLLMENT, classes: [] },
      renewalPending: true,
      materialOutlook: [{ ...BOOK, status: "ACQUIRE" }],
    }),
  ]);
  assert.match(
    text,
    /Turma\|Escolher turma\|.*O que falta\|.*Renovar matrícula\|Livro a comprar\|E2\|Vender livro/u,
  );
  assert.ok(links.some((href) => href.includes("renovarContrato=contract")));
  // Selling is offered once, where the book is missing.
  const sales = links.filter((href) => href.includes("material=vender"));
  assert.equal(sales.length, 1);
  assert.ok(sales[0]!.includes(`livro=${BOOK.stageId}`));
});

void it("says beside its contract that a book is still to be chosen, whatever the next one is", () => {
  const repeats = { ...BOOK, status: "REPEAT" as const };
  const told = row({ bookToSet: true, materialOutlook: [repeats] });
  assert.match(show([told]).text, /O que falta\|Livro a definir\|/u);
  const second = row({ id: "second", bookToSet: true, materialOutlook: [repeats] });
  const { text } = show([row({ materialOutlook: [repeats] }), second]);
  assert.equal(text.match(/Livro a definir/gu)?.length, 1);
});

for (const [status, label] of [
  ["QUITADO", "Quitado"],
  ["SEM_SALDO", "Sem saldo a cobrar"],
  ["CANCELADO", "Encerrada"],
  ["INADIMPLENTE", "Com vencido"],
] as const)
  void it(`says ${label}, and how much is overdue today`, () => {
    assert.ok(show([row({ status })]).text.includes(`|${label}|`));
    const { text } = show([row({ status, overdueTodayCents: 16_960 })]);
    assert.match(text, /\|Vencido R\$ 169,60\|/u);
    assert.equal(text.includes(`|${label}|`), status !== "INADIMPLENTE");
  });

void it("the follow-up shows only the enrollments with something to renew or to buy", () => {
  const other = row({ id: "old", enrollment: { ...ENROLLMENT, id: "old", semesters: ["2025.2"] } });
  const { text } = show([row({ renewalPending: true }), other], true);
  assert.match(text, /Matrícula 2026\.1/u);
  assert.doesNotMatch(text, /Matrícula 2025\.2/u);
  // What was bought stays in sight there.
  assert.match(text, /Livro adquirido\|E2/u);
});

void it("shows grouped enrollments, loading, empty and filtered states, and hides stale rows on error", async () => {
  const queryClient = new QueryClient();
  const client = createTRPCClient();
  const filters: ContractFilters = {
    page: 1,
    search: "",
    followUp: false,
    materialState: undefined,
    scheduleType: undefined,
    payerId: undefined,
    studentId: undefined,
    startsFrom: undefined,
    endsTo: undefined,
    status: undefined,
    missing: undefined,
    setPage: () => {},
    setFilters: () => {},
  };
  const key = (): ReturnType<typeof getQueryKey> =>
    getQueryKey(trpc.finance.listEnrollments, contractListInput(filters), "query");
  const render = (): string =>
    renderToStaticMarkup(
      React.createElement(trpc.Provider, {
        client,
        queryClient,
        children: React.createElement(
          QueryClientProvider,
          { client: queryClient },
          React.createElement(
            SearchParamsContext.Provider,
            { value: new URLSearchParams() },
            React.createElement(ContractsTable, { filters }),
          ),
        ),
      }),
    );
  assert.match(render(), /aria-busy="true"/u);
  queryClient.setQueryData(key(), { rows: [], total: 0 });
  assert.ok(render().includes(copyPt.noContractRegistered));
  filters.search = "teste";
  queryClient.setQueryData(key(), { rows: [], total: 0 });
  assert.match(render(), /Nenhum resultado encontrado/u);
  queryClient.setQueryData(key(), { rows: [row(), row({ id: "second" })], total: 1 });
  assert.equal(render().split(row().student.fullName).length, 2);
  await assert.rejects(
    queryClient.fetchQuery({
      queryKey: key(),
      queryFn: () => Promise.reject(new Error("offline")),
    }),
    /^Error: offline$/u,
  );
  const failed = render();
  assert.ok(failed.includes(copyPt.contractsLoadFailed));
  assert.ok(!failed.includes(row().student.fullName));
  queryClient.clear();
});
