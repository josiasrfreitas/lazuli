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
