import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";
import { db } from "@lazuli/db";
import {
  ADMIN,
  callHttpMutation,
  cleanFinanceOrdersDatabase,
  createPayer,
  createStudent,
  DEFAULT_ORDER_INPUT,
  ensureAdminUser,
  HTTP_OK,
} from "../support/finance-test-support.js";

const PREFIX = "Material cancel HTTP ";
const HTTP_BAD_REQUEST = 400;
const HTTP_FORBIDDEN = 403;
const HTTP_UNAUTHORIZED = 401;
const REASON = "Aluno desistiu do livro";
const ACTION = "finance.cancelMaterialOrder";

type Cancelled = { result: { data: { json: { orderId: string } } } };

void before(async () => {
  await db.$connect();
});
void beforeEach(async () => {
  await db.activityEvent.deleteMany({ where: { action: ACTION } });
  await cleanFinanceOrdersDatabase(PREFIX);
  await ensureAdminUser();
});
void after(async () => {
  await db.activityEvent.deleteMany({ where: { action: ACTION } });
  await cleanFinanceOrdersDatabase(PREFIX);
  await db.$disconnect();
});

async function createOrder(kind: "MATERIAL" | "TUITION"): Promise<string> {
  const payer = await createPayer("Payer", PREFIX);
  const student = await createStudent("Student", PREFIX);
  const response = await callHttpMutation({
    path: "finance.createOrder",
    body: {
      ...DEFAULT_ORDER_INPUT,
      commandId: randomUUID(),
      kind,
      payer: { mode: "existing", payerId: payer.id },
      beneficiaryStudentIds: [student.id],
    },
  });
  const body = (await response.json()) as { result: { data: { json: { order: { id: string } } } } };
  return body.result.data.json.order.id;
}

void describe("finance.cancelMaterialOrder over the tRPC HTTP boundary", () => {
  void it("cancels a material for an admin, serializes the result and records the activity", async () => {
    const orderId = await createOrder("MATERIAL");
    const commandId = crypto.randomUUID();
    const response = await callHttpMutation({
      path: ACTION,
      body: { orderId, reason: REASON, commandId },
    });
    assert.equal(response.status, HTTP_OK);
    const body = (await response.json()) as Cancelled;
    assert.equal(body.result.data.json.orderId, orderId);
    const order = await db.order.findUniqueOrThrow({ where: { id: orderId } });
    assert.equal(order.cancelledReason, REASON);
    assert.equal(order.updatedById, ADMIN.id);
    const events = await db.activityEvent.findMany({ where: { action: ACTION } });
    assert.equal(events.length, 1);
    assert.equal(events[0]!.title, "Material cancelado");
    assert.equal(events[0]!.description, REASON);
    assert.equal(events[0]!.subjectId, orderId);
  });

  void it("rejects a short reason, a tuition order, a teacher and an anonymous caller", async () => {
    const materialId = await createOrder("MATERIAL");
    const tuitionId = await createOrder("TUITION");
    const commandId = crypto.randomUUID();
    assert.equal(await status({ orderId: materialId, reason: "ab", commandId }), HTTP_BAD_REQUEST);
    assert.equal(await status({ orderId: tuitionId, reason: REASON, commandId }), 404);
    assert.equal(
      await status({ orderId: materialId, reason: REASON, commandId }, { role: "TEACHER" }),
      HTTP_FORBIDDEN,
    );
    assert.equal(
      await status({ orderId: materialId, reason: REASON, commandId }, null),
      HTTP_UNAUTHORIZED,
    );
    const material = await db.order.findUniqueOrThrow({ where: { id: materialId } });
    assert.equal(material.cancelledAt, null);
    assert.equal(await db.activityEvent.count({ where: { action: ACTION } }), 0);
  });
});

async function status(body: object, staffUser?: null | { role: "TEACHER" }): Promise<number> {
  const response = await callHttpMutation({
    path: ACTION,
    body,
    ...(staffUser === undefined
      ? {}
      : { staffUser: staffUser === null ? null : { ...ADMIN, ...staffUser } }),
  });
  return response.status;
}
