import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { ApiClient } from "@lazuli/auth/capabilities";

import type { JsonValue } from "../../src/catalog/definition.js";
import { exportAccess } from "../../src/catalog/export.js";
import { runCatalogKey, type CatalogResult } from "../../src/catalog/run.js";
import { FIXTURE_ITEMS, sessionFor } from "../support/catalog-fixtures.js";
import { CATALOG_ITEMS } from "../../src/catalog/registry.js";
import {
  PROFILES,
  captureCatalogRead,
  databaseReached,
  type Profile,
} from "../support/catalog-probes.js";

/*
 * Who may run and export each catalog item, for every profile and client, written out by hand.
 * Calls go through the real read procedures over a database that can never answer, so an
 * admitted call to a real item ends in `read` (it reached the database past every gate of the
 * catalog and of the procedures it calls); test items return rows (`ok`). A refusal is the
 * `denied` data class; `invalid` is an item the client is not offered.
 *
 * TEACHER: in this version the catalog is for administrative profiles (the owner opens the chat
 * to administrators first), so a teacher is refused every item as `administrative`.
 */

const CALLS: Record<string, { key: string; input: JsonValue }> = {
  indicadores: { key: "indicadores_pedagogicos", input: {} },
  "indicadores/professor": { key: "indicadores_pedagogicos", input: { groupBy: ["professor"] } },
  receita: { key: "receita_mensal", input: {} },
  "alunos/situacao": { key: "teste_alunos", input: { filters: { situacao: "em_atraso" } } },
  expenseMonths: { key: "despesas_mensais", input: {} },
  expenseCategories: { key: "despesas_por_categoria", input: {} },
  payablesPosition: { key: "posicao_a_pagar", input: {} },
  largestExpenses: { key: "maiores_despesas", input: {} },
  expenseRevenue: { key: "despesas_e_receita", input: {} },
  pendente: { key: "teste_pendente", input: {} },
  colaboradores: { key: "teste_colaboradores", input: {} },
};

const EXPECTED = `
action  call                   client  ANON            SYSTEM_ADMIN  ADMIN               COORDINATOR          SECRETARY             TEACHER
run     indicadores            app     administrative  read          read                read                 read                  administrative
run     indicadores            chat    administrative  read          read                read                 read                  administrative
run     indicadores            cli     administrative  read          read                read                 read                  administrative
run     indicadores/professor  app     administrative  read          read                teacher-performance  teacher-performance   administrative
run     indicadores/professor  chat    administrative  read          read                teacher-performance  teacher-performance   administrative
run     indicadores/professor  cli     administrative  read          read                teacher-performance  teacher-performance   administrative
run     receita                app     administrative  read          read                revenue-totals       revenue-totals        administrative
run     receita                chat    administrative  read          read                revenue-totals       revenue-totals        administrative
run     receita                cli     administrative  read          read                revenue-totals       revenue-totals        administrative
run     alunos/situacao        app     administrative  ok            ok                  ok                   contracts-receivables administrative
run     alunos/situacao        chat    administrative  ok            ok                  ok                   contracts-receivables administrative
run     alunos/situacao        cli     administrative  ok            ok                  ok                   contracts-receivables administrative
run     pendente               app     administrative  ok            pending-validation  pending-validation   pending-validation    administrative
run     pendente               chat    invalid         invalid       invalid             invalid              invalid               invalid
run     pendente               cli     invalid         invalid       invalid             invalid              invalid               invalid
run     colaboradores          app     administrative  ok            ok                  staff-records        staff-records         administrative
run     colaboradores          chat    administrative  staff-records staff-records       staff-records        staff-records         administrative
run     colaboradores          cli     administrative  staff-records staff-records       staff-records        staff-records         administrative
export  indicadores            app     administrative  allowed       allowed             allowed              allowed               administrative
export  indicadores            chat    client          client        client              client               client                client
export  indicadores            cli     client          client        client              client               client                client
export  indicadores/professor  app     administrative  allowed       allowed             teacher-performance  teacher-performance   administrative
export  indicadores/professor  chat    client          client        client              client               client                client
export  indicadores/professor  cli     client          client        client              client               client                client
export  receita                app     administrative  allowed       allowed             revenue-totals       revenue-totals        administrative
export  receita                chat    client          client        client              client               client                client
export  receita                cli     client          client        client              client               client                client
export  alunos/situacao        app     administrative  allowed       allowed             allowed              contracts-receivables administrative
export  alunos/situacao        chat    client          client        client              client               client                client
export  alunos/situacao        cli     client          client        client              client               client                client
export  pendente               app     administrative  allowed       pending-validation  pending-validation   pending-validation    administrative
export  pendente               chat    client          client        client              client               client                client
export  pendente               cli     client          client        client              client               client                client
export  colaboradores          app     administrative  allowed       allowed             staff-records        staff-records         administrative
export  colaboradores          chat    client          client        client              client               client                client
export  colaboradores          cli     client          client        client              client               client                client
run     expenseMonths          app     administrative  read          pending-validation  pending-validation   pending-validation    administrative
run     expenseMonths          chat    invalid         invalid       invalid             invalid              invalid               invalid
run     expenseMonths          cli     invalid         invalid       invalid             invalid              invalid               invalid
export  expenseMonths          app     administrative  allowed       pending-validation  pending-validation   pending-validation    administrative
export  expenseMonths          chat    client          client        client              client               client                client
export  expenseMonths          cli     client          client        client              client               client                client
run     expenseCategories      app     administrative  read          pending-validation  pending-validation   pending-validation    administrative
run     expenseCategories      chat    invalid         invalid       invalid             invalid              invalid               invalid
run     expenseCategories      cli     invalid         invalid       invalid             invalid              invalid               invalid
export  expenseCategories      app     administrative  allowed       pending-validation  pending-validation   pending-validation    administrative
export  expenseCategories      chat    client          client        client              client               client                client
export  expenseCategories      cli     client          client        client              client               client                client
run     payablesPosition       app     administrative  read          pending-validation  pending-validation   pending-validation    administrative
run     payablesPosition       chat    invalid         invalid       invalid             invalid              invalid               invalid
run     payablesPosition       cli     invalid         invalid       invalid             invalid              invalid               invalid
export  payablesPosition       app     administrative  allowed       pending-validation  pending-validation   pending-validation    administrative
export  payablesPosition       chat    client          client        client              client               client                client
export  payablesPosition       cli     client          client        client              client               client                client
run     largestExpenses        app     administrative  read          pending-validation  pending-validation   pending-validation    administrative
run     largestExpenses        chat    invalid         invalid       invalid             invalid              invalid               invalid
run     largestExpenses        cli     invalid         invalid       invalid             invalid              invalid               invalid
export  largestExpenses        app     administrative  allowed       pending-validation  pending-validation   pending-validation    administrative
export  largestExpenses        chat    client          client        client              client               client                client
export  largestExpenses        cli     client          client        client              client               client                client
run     expenseRevenue         app     administrative  read          pending-validation  pending-validation   pending-validation    administrative
run     expenseRevenue         chat    invalid         invalid       invalid             invalid              invalid               invalid
run     expenseRevenue         cli     invalid         invalid       invalid             invalid              invalid               invalid
export  expenseRevenue         app     administrative  allowed       pending-validation  pending-validation   pending-validation    administrative
export  expenseRevenue         chat    client          client        client              client               client                client
export  expenseRevenue         cli     client          client        client              client               client                client
`;

type Expected = { action: string; call: string; client: ApiClient; cells: Record<Profile, string> };

function expectedRows(): Expected[] {
  const lines = EXPECTED.trim().split("\n");
  assert.deepEqual(lines[0]!.split(/\s+/u), ["action", "call", "client", ...PROFILES]);
  return lines.slice(1).map((line) => {
    const [action, call, client, ...cells] = line.split(/\s+/u);
    assert.equal(cells.length, PROFILES.length, line);
    return {
      action: action!,
      call: call!,
      client: client as ApiClient,
      cells: Object.fromEntries(
        PROFILES.map((profile, index) => [profile, cells[index]!]),
      ) as Record<Profile, string>,
    };
  });
}

function resultOutcome(result: CatalogResult): string {
  if (result.status === "ok") return "ok";
  return result.status === "denied" ? result.dataClass : "invalid";
}

async function observe(
  row: Pick<Expected, "action" | "call" | "client">,
  profile: Profile,
): Promise<string> {
  const session = sessionFor(profile, { client: row.client });
  const call = CALLS[row.call]!;
  if (row.action === "export") {
    const decision = exportAccess(session, call);
    return decision.status === "allowed" ? "allowed" : resultOutcome(decision);
  }
  const { result, errors } = await captureCatalogRead(() => runCatalogKey(session, call));
  if (result.status === "error") {
    assert.equal(errors[0], databaseReached);
    return "read";
  }
  assert.deepEqual(errors, []);
  return resultOutcome(result);
}

void describe("catalog access: every item × profile × client, viewing and exporting", () => {
  void it("runs and exports exactly as the table says", async () => {
    const differences: string[] = [];
    for (const row of expectedRows())
      for (const profile of PROFILES) {
        const outcome = await observe(row, profile);
        if (outcome !== row.cells[profile])
          differences.push(
            `${row.action} ${row.call} ${row.client} ${profile}: table ${row.cells[profile]}, call ${outcome}`,
          );
      }

    assert.deepEqual(differences, []);
  });

  void it("covers every item of the registry and every test item, for both actions and all three clients", () => {
    const covered = new Set(
      expectedRows().map((row) => `${row.action} ${CALLS[row.call]!.key} ${row.client}`),
    );
    const missing = [...CATALOG_ITEMS, ...FIXTURE_ITEMS].flatMap((item) =>
      ["run", "export"].flatMap((action) =>
        ["app", "chat", "cli"].flatMap((client) => {
          const cell = `${action} ${item.key} ${client}`;
          return covered.has(cell) ? [] : [cell];
        }),
      ),
    );

    assert.deepEqual(missing, []);
  });

  void it("hides pending items from the chat unless the server setting offers them, and then only to SYSTEM_ADMIN", async () => {
    const outcomes: string[] = [];
    for (const profile of ["SYSTEM_ADMIN", "ADMIN"] as const) {
      const session = sessionFor(profile, { client: "chat", offersPendingItems: true });
      outcomes.push(`${profile} ${resultOutcome(await runCatalogKey(session, CALLS.pendente!))}`);
    }

    assert.deepEqual(outcomes, ["SYSTEM_ADMIN ok", "ADMIN pending-validation"]);
  });

  void it("answers a pending item hidden from the chat exactly like a key that does not exist", async () => {
    const session = sessionFor("SYSTEM_ADMIN", { client: "chat" });
    const hidden = await runCatalogKey(session, { key: "teste_pendente" });
    const unknown = await runCatalogKey(session, { key: "nao_existe" });

    assert.equal(hidden.status, "invalid");
    assert.equal(
      hidden.status === "invalid" &&
        unknown.status === "invalid" &&
        hidden.message.replace("teste_pendente", "nao_existe"),
      unknown.status === "invalid" && unknown.message,
    );
  });
});

void it("keeps pending expense items private even when other pending items are offered", async () => {
  for (const client of ["chat", "cli"] as const) {
    const session = sessionFor("SYSTEM_ADMIN", { client, offersPendingItems: true });
    for (const item of CATALOG_ITEMS.filter(
      (candidate) =>
        candidate.requires.includes("expenses") && candidate.provenance.kind === "new-pending",
    )) {
      const result = await runCatalogKey(session, { key: item.key });
      assert.equal(result.status, "invalid", item.key);
    }
  }
});
