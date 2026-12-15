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
