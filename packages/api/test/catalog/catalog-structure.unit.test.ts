import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import { TRPCError } from "@trpc/server";

import { catalogClientFor, createCaller, type Context } from "@lazuli/api";

import type { CatalogItem } from "../../src/catalog/definition.js";
import { CATALOG_ITEMS } from "../../src/catalog/items/index.js";
import { listCatalog } from "../../src/catalog/listing.js";
import { dashboardRouter } from "../../src/dashboard/router.js";
import { financeRouter } from "../../src/finance/router.js";
import { PROCEDURE_ACCESS_TABLE } from "../trpc/procedure-access.expected.js";
import { PARITY_CASES } from "../support/catalog-parity.js";
import { pendingItem, sessionFor } from "../support/catalog-fixtures.js";
import {
  PROFILES,
  databaseReached,
  identity,
  unreachableDatabase,
} from "../support/catalog-probes.js";

const CATALOG_SOURCE = path.resolve(import.meta.dirname, "../../src/catalog");

/** What catalog code may import. No database, no Prisma, no Kysely, no write module. */
const ALLOWED_IMPORTS = new Set([
  "@lazuli/auth/capabilities",
  "@lazuli/domain",
  "@lazuli/validators",
  "../trpc/context.js",
  "../trpc/init.js",
  "../trpc/rbac.js",
  "../dashboard/router.js",
  "../finance/router.js",
  "../reports/artifact-access.js",
]);
/** An item file may import only the definition: it reaches data through `reads` alone. */
const ITEM_IMPORTS = new Set(["../definition.js"]);

function catalogFiles(): string[] {
  return readdirSync(CATALOG_SOURCE, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".ts"))
    .map((entry) => path.join(entry.parentPath, entry.name));
}

function importsOf(file: string): string[] {
  return [...readFileSync(file, "utf8").matchAll(/from\s+"([^"]+)"/gu)].map((match) => match[1]!);
}

function forbiddenImports(file: string): string[] {
  const relative = path.relative(CATALOG_SOURCE, file);
  const inItems = relative.startsWith("items/");
  // The registry also imports its sibling item files.
  const allowed = (specifier: string): boolean =>
    inItems
      ? ITEM_IMPORTS.has(specifier) || (relative === "items/index.ts" && specifier.startsWith("./"))
      : ALLOWED_IMPORTS.has(specifier) || specifier.startsWith("./");
  return importsOf(file)
    .filter((specifier) => !allowed(specifier))
    .map((specifier) => `${relative}: ${specifier}`);
}

type Kind = { _def: { type: string } };
function readQueries(): string[] {
  const dashboard: Record<string, Kind> = dashboardRouter._def.procedures;
  const finance: Record<string, Kind> = financeRouter._def.procedures;
  const routers = { dashboard, finance };
  return Object.entries(routers).flatMap(([name, procedures]) =>
    Object.entries(procedures)
      .filter(([, procedure]) => procedure._def.type === "query")
      .map(([procedure]) => `${name}.${procedure}`),
  );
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
      files.flatMap((file) => forbiddenImports(file)),
      [],
    );
  });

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
      if (item.provenance.kind !== "mirrors") return [];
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
      CATALOG_ITEMS.filter((item) => item.provenance.kind === "mirrors")
        .map((item) => item.key)
        .toSorted(),
    );
  });

  void it("classifies catalog.run in the access table with exactly the classes its items can return", () => {
    const row = PROCEDURE_ACCESS_TABLE.split("\n").find((line) => line.startsWith("catalog.run "));
    const declared = row?.trim().split(/\s+/u).at(-1)?.split(",").toSorted();
    const required = [...new Set(CATALOG_ITEMS.flatMap((item) => capabilitiesOf(item)))].toSorted();

    assert.deepEqual(declared, required);
  });
});

void describe("catalog listing", () => {
  void it("gives the model the same bytes for every profile and every call, per client", () => {
    for (const client of ["app", "chat"] as const) {
      const prompts = PROFILES.map(
        (profile) => listCatalog(sessionFor(profile, { client })).prompt,
      );
      prompts.push(listCatalog(sessionFor("ADMIN", { client })).prompt);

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
    const coordinator = catalogClientFor(context("COORDINATOR"));
    const admin = catalogClientFor(context("ADMIN"));

    assert.deepEqual(Object.keys(coordinator).toSorted(), ["list", "run"]);
    assert.deepEqual(await coordinator.run("receita_mensal"), {
      status: "denied",
      dataClass: "revenue-totals",
    });
    await assert.rejects(
      admin.run("receita_mensal"),
      (error: Error) => error instanceof TRPCError && error.cause === databaseReached,
    );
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
