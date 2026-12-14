import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import { TRPCError } from "@trpc/server";

import { createCatalogClientForRequest, createCaller, type Context } from "@lazuli/api";

import type { CatalogItem } from "../../src/catalog/definition.js";
import { exportCapabilities } from "../../src/catalog/export.js";
import { CATALOG_ITEMS } from "../../src/catalog/registry.js";
import { listCatalog } from "../../src/catalog/listing.js";
import { catalogReadRouter } from "../../src/catalog/reads.js";
import { forbiddenImports } from "../support/catalog-imports.js";
import { PROCEDURE_ACCESS_TABLE } from "../trpc/procedure-access.expected.js";
import { PARITY_CASES } from "../support/catalog-parity.js";
import { pendingItem, sessionFor } from "../support/catalog-fixtures.js";
import {
  PROFILES,
  captureCatalogRead,
  databaseReached,
  identity,
  unreachableDatabase,
} from "../support/catalog-probes.js";

const CATALOG_SOURCE = path.resolve(import.meta.dirname, "../../src/catalog");

function catalogFiles(): string[] {
  return readdirSync(CATALOG_SOURCE, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.[cm]?[jt]sx?$/u.test(entry.name))
    .map((entry) => path.join(entry.parentPath, entry.name));
}

function readQueries(): string[] {
  // tRPC flattens nested procedure names at runtime.
  const flat: Record<string, { _def: { type: string } }> = catalogReadRouter._def
    .procedures as never;
  const procedures = Object.entries(flat);
  assert.ok(procedures.every(([, procedure]) => procedure._def.type === "query"));
  return procedures.map(([name]) => name);
}

function derivedProblem(item: CatalogItem): string | false {
  const measures = Object.keys(item.measures);
  return (
    Object.values(item.derived ?? {}).some((column) =>
      (column.derive.kind === "ratio"
        ? [column.derive.numerator, column.derive.denominator]
        : [column.derive.of]
      ).some((source) => !measures.includes(source)),
    ) && "a derived column reads something other than a measure"
  );
}

function groupSizeProblem(item: CatalogItem): string | false {
  return (
    item.groupSizeMeasure !== undefined &&
    item.measures[item.groupSizeMeasure]?.type !== "number" &&
    "group size must name a numeric measure"
  );
}

function declarationProblems(item: CatalogItem): string[] {
  const dimensions = Object.keys(item.dimensions);
  const problems = [
    !/^[a-z][a-z0-9_]*$/u.test(item.key) && "key is not snake_case",
    (item.description.includes("\n") || item.description.length > 200) &&
      "description is not one line",
    item.groupBy.default.some((name) => !dimensions.includes(name)) &&
      "default groupBy names an unknown dimension",
    (item.groupBy.default.length < item.groupBy.min ||
      item.groupBy.default.length > item.groupBy.max) &&
      "default groupBy outside min/max",
    groupSizeProblem(item),
    derivedProblem(item),
    item.provenance.kind === "new-validated" &&
      !/^\d{4}-\d{2}-\d{2}$/u.test(item.provenance.validatedOn) &&
      "validatedOn is not a date",
  ];
  return problems
    .filter((problem) => problem !== false)
    .map((problem) => `${item.key}: ${problem}`);
}

function capabilitiesOf(item: CatalogItem): string[] {
  const parts = [
    ...Object.values(item.dimensions),
    ...Object.values(item.filters),
    ...Object.values(item.measures),
    ...Object.values(item.derived ?? {}),
  ];
  return [...item.requires, ...parts.flatMap((part) => part.requires ?? [])];
}

void describe("catalog structure", () => {
  void it("imports no database, Prisma, Kysely or write module, and items import only the definition", () => {
    const files = catalogFiles();
    assert.ok(
      files.some((file) => file.includes(`${path.sep}items${path.sep}`)),
      "no item file found",
    );

    assert.deepEqual(
      files.flatMap((file) => forbiddenImports(file, path.relative(CATALOG_SOURCE, file))),
      [],
    );
  });

  void it("exposes exactly the reviewed named queries to catalog items", () => {
    assert.deepEqual(readQueries().toSorted(), [
      "classes.list",
      "classes.rosterAverages",
      "dashboard.adminMetrics",
      "dashboard.enrollmentProduction",
      "dashboard.home",
      "dashboard.leadPerformance",
      "dashboard.pedagogicalDemand",
      "dashboard.pedagogicalIndicators",
      "dashboard.pedagogicalPeriods",
      "dashboard.pedagogicalRetention",
      "dashboard.pedagogicalRetentionTeachers",
      "dashboard.pendingLessonSummaries",
      "dashboard.placementDemand",
      "dashboard.schoolRetention",
      "dashboard.teachingActivity",
      "dashboard.weeklyAttendance",
      "finance.analytics",
      "finance.contractClosings",
      "finance.expenseCategories",
      "finance.expenseMonths",
      "finance.expenseRevenue",
      "finance.installments",
      "finance.largestExpenses",
      "finance.listContracts",
      "finance.overdueList",
      "finance.payablesPosition",
      "finance.receivablesSnapshot",
      "semesterOrganization.detail",
      "teachers.list",
      "teachers.metrics",
      "teachingPrograms.directory",
    ]);
  });

  const fixtures = path.join(import.meta.dirname, "fixtures");
  for (const name of readdirSync(fixtures)) {
    void it(`rejects the import bypass in ${name}`, () => {
      const relative = name.startsWith("item-") ? "items/example.ts" : "definition.ts";
      assert.ok(forbiddenImports(path.join(fixtures, name), relative).length > 0);
    });
  }

  void it("declares every item consistently", () => {
    const keys = CATALOG_ITEMS.map((item) => item.key);

    assert.equal(new Set(keys).size, keys.length, "duplicate key");
    assert.deepEqual(
      CATALOG_ITEMS.flatMap((item) => declarationProblems(item)),
      [],
    );
  });

  void it("names, for every mirroring item, a query of the read router and a parity case", () => {
    const queries = readQueries();
    const problems = CATALOG_ITEMS.flatMap((item) => {
      if (item.provenance.kind === "new-validated" || item.provenance.read === undefined) return [];
      return [
        ...(queries.includes(item.provenance.read)
          ? []
          : [`${item.key}: ${item.provenance.read} is not a read query`]),
        ...((PARITY_CASES[item.key]?.length ?? 0) > 0 ? [] : [`${item.key}: no parity case`]),
      ];
    });

    assert.deepEqual(problems, []);
    assert.deepEqual(
      Object.keys(PARITY_CASES).toSorted(),
      CATALOG_ITEMS.filter(
        (item) => item.provenance.kind !== "new-validated" && item.provenance.read !== undefined,
      )
        .map((item) => item.key)
        .toSorted(),
    );
  });

  for (const procedure of ["catalog.run", "catalog.requestExport"]) {
    void it(`classifies ${procedure} in the access table with all required classes`, () => {
      const row = PROCEDURE_ACCESS_TABLE.split("\n").find((line) =>
        line.startsWith(procedure + " "),
      );
      const declared = row?.trim().split(/\s+/u).at(-1)?.split(",").toSorted();
      const required = CATALOG_ITEMS.flatMap((item) => [
        ...capabilitiesOf(item),
        ...(procedure === "catalog.requestExport" ? exportCapabilities(item) : []),
      ]);
      assert.deepEqual(declared, [...new Set(required)].toSorted());
    });
  }
});

void describe("catalog listing", () => {
  void it("gives the model the same bytes for every profile and every call, per client", () => {
    for (const items of [undefined, CATALOG_ITEMS])
      for (const client of ["app", "chat", "cli"] as const) {
        const prompts = PROFILES.map(
          (profile) =>
            listCatalog(sessionFor(profile, { client, ...(items ? { items } : {}) })).prompt,
        );
        prompts.push(
          listCatalog(sessionFor("ADMIN", { client, ...(items ? { items } : {}) })).prompt,
        );

        assert.equal(new Set(prompts).size, 1, client);
      }
    assert.deepEqual(
      PROFILES.map((profile) =>
        JSON.stringify(
          listCatalog(sessionFor(profile, { client: "chat" })).items.map(
            ({ allowed: _allowed, ...rest }) => rest,
          ),
        ),
      ),
      PROFILES.map(() =>
        JSON.stringify(
          listCatalog(sessionFor("SECRETARY", { client: "chat" })).items.map(
            ({ allowed: _allowed, ...rest }) => rest,
          ),
        ),
      ),
    );
  });

  void it("lists every item to a restricted person, with whether they may run it", () => {
    const listing = listCatalog(
      sessionFor("COORDINATOR", { client: "chat", items: CATALOG_ITEMS }),
    );

    assert.deepEqual(
      listing.items.map((item) => [item.key, item.allowed]),
      [
        ["indicadores_pedagogicos", true],
        ["receita_mensal", false],
        ["demanda_por_estagio", true],
        ["frequencia_turma", true],
        ["frequencia_semanal", true],
        ["composicao_saude", true],
        ["cobertura_indicadores", true],
        ["retencao_semestral", true],
        ["receita_anual", false],
        ["meios_pagamento", false],
        ["saldo_vencido", false],
        ["atraso_por_faixa", false],
        ["parcelas_vencidas", true],
        ["posicao_recebiveis", false],
      ],
    );
    assert.ok(listing.prompt.includes("receita_mensal"));
    assert.ok(listing.prompt.includes("professor[teacher-performance]"));
  });

  void it("offers pending items through the web application but not through the chat", () => {
    const keys = (client: "app" | "chat"): boolean =>
      listCatalog(sessionFor("SYSTEM_ADMIN", { client })).items.some(
        (item) => item.key === pendingItem.key,
      );

    assert.deepEqual([keys("app"), keys("chat")], [true, false]);
    assert.equal(
      listCatalog(sessionFor("SYSTEM_ADMIN", { client: "chat" })).prompt.includes(pendingItem.key),
      false,
    );
  });
});

function context(profile: (typeof PROFILES)[number]): Context {
  return {
    db: unreachableDatabase,
    staffUser: identity(profile),
    now: new Date("2026-12-13T15:00:00Z"),
  };
}

void describe("the chat's entry point", () => {
  void it("hands out only list and run, bound to the person through the chat", async () => {
    const coordinator = createCatalogClientForRequest(context("COORDINATOR"));
    const admin = createCatalogClientForRequest(context("ADMIN"));

    assert.deepEqual(Object.keys(coordinator).toSorted(), ["list", "run"]);
    assert.deepEqual(await coordinator.run("receita_mensal"), {
      status: "denied",
      dataClass: "revenue-totals",
    });
    const { result, errors } = await captureCatalogRead(() => admin.run("receita_mensal"));
    assert.deepEqual(result, { status: "error" });
    assert.equal(errors[0], databaseReached);
    assert.equal(
      admin.list().prompt,
      listCatalog(sessionFor("ADMIN", { client: "chat", items: CATALOG_ITEMS })).prompt,
    );
  });

  void it("cannot be widened by what the caller sends: the client is not an input", async () => {
    const caller = createCaller(context("ADMIN"));

    await assert.rejects(
      caller.catalog.run({ key: "indicadores_pedagogicos", client: "chat" } as never),
      (error: Error) => error instanceof TRPCError && error.code === "BAD_REQUEST",
    );
    const smuggled = await caller.catalog.run({
      key: "indicadores_pedagogicos",
      input: { client: "chat" },
    });
    assert.equal(smuggled.status, "invalid");
  });

  void it("answers a restricted person through the web application with the typed refusal, not FORBIDDEN", async () => {
    const caller = createCaller(context("SECRETARY"));

    assert.deepEqual(await caller.catalog.run({ key: "receita_mensal" }), {
      status: "denied",
      dataClass: "revenue-totals",
    });
    assert.deepEqual(await caller.catalog.exportAccess({ key: "receita_mensal" }), {
      status: "denied",
      dataClass: "revenue-totals",
    });
  });
});
