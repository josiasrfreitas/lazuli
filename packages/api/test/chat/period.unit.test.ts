import type { TransactionClient } from "@lazuli/db";
import assert from "node:assert/strict";
import { it } from "node:test";
import { chatPeriod } from "../../src/chat/period.js";
import { rejection } from "../../src/catalog/rejection.js";

void it("normalizes inclusive Portuguese and ISO ranges and resolves the school semester", async () => {
  const range = { from: "2026-08", to: "2026-12" };
  const resolve = (period: string): ReturnType<typeof chatPeriod> =>
    chatPeriod(period, { today: "2026-12-15", semester: () => Promise.resolve(range) });
  for (const value of ["agosto a dezembro de 2026", "2026-08..2026-12", "último semestre"])
    assert.deepEqual(await resolve(value), range);
  assert.deepEqual(await resolve("este mês"), { from: "2026-12", to: "2026-12" });
  assert.equal(await resolve("inválido"), "inválido");
  assert.match(rejection("invalid_period").message, /from.*to/u);
});
void it("uses the last completed school semester down to its inclusive days", async () => {
  const { datasetPlan, consultDataset } = await import("../../src/chat/dataset.js");
  const { memoryChatStore } = await import("../support/chat-test-support.js");
  const { staff } = await import("../support/catalog-probes.js");
  const store = memoryChatStore();
  store.readTool = async (read) =>
    read({
      period: {
        findFirst: () =>
          Promise.resolve({
            name: "2026.1",
            startDate: new Date("2026-02-12"),
            endDate: new Date("2026-06-15"),
          }),
      },
    } as object as TransactionClient);
  const plan = datasetPlan({
    store,
    access: staff("SYSTEM_ADMIN"),
    startedAt: new Date("2026-12-14T15:00:00Z"),
  });
  assert.deepEqual(await plan.period!("último semestre", true), { semester: "2026.1" });
  const period = await plan.period!("último semestre");
  assert.deepEqual(period, { from: "2026-02-12", to: "2026-06-15" });
  await consultDataset(plan, {
    input: {
      dataset: "recebiveis",
      period,
      measures: ["parcela.previsto"],
      groupBy: ["inexistente"],
    },
    calls: [],
    simulate: false,
  });
  assert.equal(plan.rejected, undefined, "calendar lookup already read the database");
});

void it("resolves named and current semesters from the school calendar only", async () => {
  const { datasetPlan } = await import("../../src/chat/dataset.js");
  const { memoryChatStore } = await import("../support/chat-test-support.js");
  const { staff } = await import("../support/catalog-probes.js");
  const store = memoryChatStore();
  type Lookup = {
    deletedAt: null;
    name?: string;
    startDate?: { lte: Date };
    endDate?: { gte: Date };
  };
  const lookups: Lookup[] = [];
  store.readTool = async (read) =>
    read({
      period: {
        findFirst: ({ where }: { where: Lookup }) => {
          lookups.push(where);
          return Promise.resolve({
            name: "2031.1",
            startDate: new Date("2031-02-10"),
            endDate: new Date("2031-07-02"),
          });
        },
      },
    } as object as TransactionClient);
  const plan = datasetPlan({
    store,
    access: staff("SYSTEM_ADMIN"),
    startedAt: new Date("2031-03-14T15:00:00Z"),
  });
  const dates = { from: "2031-02-10", to: "2031-07-02" };
  assert.deepEqual(await plan.period!("2031.1"), dates);
  assert.deepEqual(await plan.period!("semestre atual"), dates);
  assert.equal(await plan.period!("2031.3"), "2031.3");
  const day = new Date("2031-03-14");
  assert.deepEqual(lookups, [
    { deletedAt: null, name: "2031.1" },
    { deletedAt: null, startDate: { lte: day }, endDate: { gte: day } },
  ]);
});
