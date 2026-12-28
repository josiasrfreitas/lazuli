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

async function cleanup({
  contractId,
  orderId,
  studentId,
  payerId,
}: Awaited<ReturnType<typeof restructureFixture>>): Promise<void> {
  await db.activityEvent.deleteMany({ where: { subjectId: contractId } });
  await db.contractRestructure.deleteMany({ where: { contractId } });
  await db.installment.deleteMany({ where: { orderId } });
  await db.order.delete({ where: { id: orderId } });
  await db.contract.delete({ where: { id: contractId } });
  await db.student.delete({ where: { id: studentId } });
  await db.payer.delete({ where: { id: payerId } });
}

void test("a terms-only confirmation records a distinct financial activity once across retries", async () => {
  await ensureAdminUser();
  const fixture = await restructureFixture(db);
  const { contractId } = fixture;
  try {
    const values = {
      contractId,
      operations: [{ type: "SET_TERMS", scope: "UPCOMING", terms: { fixedLateFeeCents: 500 } }],
    };
    const preview = await callHttpQuery({
      path: "finance.previewContractRestructure",
      body: values,
    });
    assert.equal(preview.status, HTTP_OK);
    const response = (await preview.json()) as { result: { data: { json: { version: string } } } };
    const reason = "Atualização da multa fixa";
    const command = {
      path: "finance.confirmContractRestructure",
      body: {
        ...values,
        version: response.result.data.json.version,
        commandId: randomUUID(),
        reason,
      },
    };
    const confirmed = await callHttpMutation(command);
    assert.equal(confirmed.status, HTTP_OK);
    const replay = await callHttpMutation(command);
    assert.deepEqual(await replay.json(), await confirmed.json());
    const events = await db.activityEvent.findMany({
      where: { subjectId: contractId },
      select: { action: true, title: true, area: true, description: true },
    });
    assert.deepEqual(events, [
      {
        action: "finance.changeContractTerms",
        title: "Condições do contrato alteradas",
        area: "FINANCIAL",
        description: `${reason} · Multa por atraso de R$ 0,00 para R$ 5,00`,
      },
    ]);
  } finally {
    await cleanup(fixture);
  }
});

void test("HTTP preview and confirmation enforce staff access, serialize totals and record one activity per command", async () => {
  await ensureAdminUser();
  const fixture = await restructureFixture(db);
  const { contractId, installmentId } = fixture;
  const path = "finance.confirmContractRestructure";
  const reason = "Alteração combinada com o pagador";
  const commandId = randomUUID();
  const query = {
    path: "finance.previewContractRestructure",
    body: {
      contractId,
      operations: [
        { type: "REMOVE", installmentId },
        {
          type: "SET_TERMS",
          scope: "UPCOMING",
          terms: { fixedLateFeeCents: 500, interestRatePctMonthly: 1 },
        },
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
    assert.match(version, /^[a-f0-9]{64}\.[a-f0-9]{64}$/u);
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
    assert.equal(
      events[0]!.description,
      `${reason} · Juros por mês de atraso de R$ 0,00 (0%) para R$ 1,00 (1%); Multa por atraso de R$ 0,00 para R$ 5,00; Parcela 1 removida: 10/02/2025, R$ 100,01`,
    );
    assert.equal(events[0]!.title, "Contrato remanejado");
  } finally {
    await cleanup(fixture);
  }
});

void test("HTTP edits one installment without a reason and undoes it from the history", async () => {
  await ensureAdminUser();
  const fixture = await restructureFixture(db);
  const { contractId, installmentId, orderId } = fixture;
  const values = {
    contractId,
    operations: [{ type: "MOVE", installmentId, dueDate: "2025-02-20" }],
  };
  type Body<T> = { result: { data: { json: T } } };
  try {
    const preview = await callHttpQuery({
      path: "finance.previewContractRestructure",
      body: values,
    });
    const { version } = ((await preview.json()) as Body<{ version: string }>).result.data.json;
    const confirmed = await callHttpMutation({
      path: "finance.confirmContractRestructure",
      body: { ...values, version, commandId: randomUUID() },
    });
    assert.equal(confirmed.status, HTTP_OK);
    const { restructureId } = ((await confirmed.json()) as Body<{ restructureId: string }>).result
      .data.json;
    const undo = {
      path: "finance.undoContractRestructure",
      body: { contractId, restructureId, commandId: randomUUID() },
    };
    const denied = await callHttpMutation({ ...undo, staffUser: { ...ADMIN, role: "TEACHER" } });
    assert.equal(denied.status, 403);
    const undone = await callHttpMutation(undo);
    assert.equal(undone.status, HTTP_OK);
    const replay = await callHttpMutation(undo);
    assert.deepEqual(await replay.json(), await undone.json());
    const row = await db.installment.findFirstOrThrow({ where: { orderId } });
    assert.deepEqual(row.dueDate, new Date("2025-02-10"));
    const events = await db.activityEvent.findMany({
      where: { subjectId: contractId },
      orderBy: { action: "asc" },
    });
    assert.deepEqual(
      events.map((event) => event.action),
      ["finance.restructureContract", "finance.undoContractRestructure"],
    );
    assert.equal(events[0]!.description, "Parcela 1: vencimento de 10/02/2025 para 20/02/2025");
  } finally {
    await cleanup(fixture);
  }
});
