import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test, after } from "node:test";
import { db } from "@lazuli/db";
import {
  ADMIN,
  callHttpMutation,
  callHttpQuery,
  ensureAdminUser,
  HTTP_OK,
} from "../support/finance-test-support.js";
import { restructureFixture } from "../support/restructure-fixture.js";

void after(() => db.$disconnect());

void test("HTTP preview and confirmation enforce staff access, serialize totals and record one activity per command", async () => {
  await ensureAdminUser();
  const { contractId, studentId, payerId, orderId, installmentId } = await restructureFixture(db);
  const path = "finance.confirmContractRestructure";
  const reason = "Alteração combinada com o pagador";
  const commandId = randomUUID();
  const query = {
    path: "finance.previewContractRestructure",
    body: {
      contractId,
      operations: [
        { type: "REMOVE", installmentId },
        { type: "SET_TERMS", terms: { fixedLateFeeCents: 500, interestRatePctMonthly: 1 } },
      ],
    },
  };
  try {
    const unauthenticated = await callHttpQuery({ ...query, staffUser: null });
    assert.equal(unauthenticated.status, 401);
    const preview = await callHttpQuery(query);
    assert.equal(preview.status, HTTP_OK);
    const response = (await preview.json()) as {
      result: {
        data: { json: { version: string; orders: { afterCents: number; beforeCents: number }[] } };
      };
    };
    const { orders, version } = response.result.data.json;
    assert.equal(orders[0]!.beforeCents, 10_001);
    assert.equal(orders[0]!.afterCents, 0);
    assert.match(version, /^[a-f0-9]{64}$/u);
    const body = { ...query.body, version, reason, commandId };
    const denied = await callHttpMutation({ path, body, staffUser: { ...ADMIN, role: "TEACHER" } });
    assert.equal(denied.status, 403);
    const invalid = await callHttpMutation({ path, body: { ...body, reason: "  " } });
    assert.equal(invalid.status, 400);
    const confirmed = await callHttpMutation({ path, body });
    assert.equal(confirmed.status, HTTP_OK);
    const result = (await confirmed.json()) as {
      result: { data: { json: { contractId: string; restructureId: string } } };
    };
    assert.equal(result.result.data.json.contractId, contractId);
    const audit = await db.contractRestructure.findUniqueOrThrow({ where: { commandId } });
    assert.equal(result.result.data.json.restructureId, audit.id);
    const replay = await callHttpMutation({ path, body });
    assert.deepEqual(await replay.json(), result);
    const read = await callHttpQuery({ path: "finance.contractTerms", body: { contractId } });
    assert.equal(read.status, HTTP_OK);
    const terms = (await read.json()) as {
      result: { data: { json: { fixedLateFeeCents: number; interestRatePctMonthly: number } } };
    };
    assert.equal(terms.result.data.json.fixedLateFeeCents, 500);
    assert.equal(terms.result.data.json.interestRatePctMonthly, 1);
    const events = await db.activityEvent.findMany({ where: { subjectId: contractId } });
    assert.equal(events.length, 1);
    assert.equal(events[0]!.action, "finance.restructureContract");
    assert.equal(events[0]!.actorId, ADMIN.id);
    assert.equal(events[0]!.description, reason);
    assert.equal(events[0]!.title, "Contrato remanejado");
  } finally {
    await db.activityEvent.deleteMany({ where: { subjectId: contractId } });
    await db.contractRestructure.deleteMany({ where: { contractId } });
    await db.installment.deleteMany({ where: { orderId } });
    await db.order.delete({ where: { id: orderId } });
    await db.contract.delete({ where: { id: contractId } });
    await db.student.delete({ where: { id: studentId } });
    await db.payer.delete({ where: { id: payerId } });
  }
});
