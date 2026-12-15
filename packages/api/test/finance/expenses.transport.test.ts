import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, it } from "node:test";
import { db } from "@lazuli/db";
import {
  ADMIN,
  callHttpMutation,
  callHttpQuery,
  contextFor,
} from "../support/finance-test-support.js";
import { createCaller } from "@lazuli/api";

void after(() => db.$disconnect());

void it("records a one-off bill and its due date for the session author, reusing the supplier", async () => {
  const id = randomUUID();
  const staffUser = { ...ADMIN, id, email: `expense-${id}@example.test` };
  const input = {
    supplierName: `Fornecedor ${id}`,
    reasonText: "Energia elétrica",
    amountCents: 18000,
    competence: "2026-10",
    dueDate: "2026-11-10",
  };
  const create = (body: typeof input & { createdById?: string }): Promise<Response> =>
    callHttpMutation({ path: "finance.createExpense", body, staffUser });
  await db.user.create({ data: staffUser });
  try {
    const anonymous = await callHttpMutation({
      path: "finance.createExpense",
      body: input,
      staffUser: null,
    });
    assert.equal(anonymous.status, 401);
    for (const invalid of [
      { ...input, createdById: randomUUID() },
      { ...input, dueDate: "2026-02-31" },
      { ...input, amountCents: 1.5 },
    ]) {
      const response = await create(invalid);
      assert.equal(response.status, 400);
    }
    const responses = await Promise.all([
      create(input),
      create({ ...input, dueDate: "2026-11-09" }),
    ]);
    for (const response of responses) assert.equal(response.status, 200);
    const caller = createCaller(contextFor(staffUser)).finance;
    const { rows: expenses } = await caller.expenses({ supplier: input.supplierName });
    assert.equal(expenses.length, 2);
    assert.ok(expenses[0]!.createdAt >= expenses[1]!.createdAt);
    const { rows: installments } = await caller.payables({ supplier: input.supplierName });
    assert.deepEqual(
      installments.map((row) => row.dueDate),
      ["2026-11-09", "2026-11-10"],
    );
    const { result } = (await responses[0].json()) as {
      result: { data: { json: { id: string } } };
    };
    const expenseId = result.data.json.id;
    const expensePayables = await caller.payables({ expenseId });
    assert.deepEqual(expensePayables.rows, [installments[1]]);
    assert.equal(installments[1]!.openCents, 18000);
    const record = await db.expense.findUniqueOrThrow({
      where: { id: expenseId },
      include: { installments: true },
    });
    assert.equal(record.competence.toISOString().slice(0, 10), "2026-10-01");
    assert.equal(record.createdById, id);
    assert.equal(record.reasonId, null);
    assert.equal(record.reasonText, input.reasonText);
    assert.equal(expenses[0]!.reason, input.reasonText);
    const localOnly = "Uso exclusivo " + id;
    await caller.createExpense({ ...input, reasonText: localOnly });
    const localSearch = await caller.expenseReasons({ query: localOnly });
    assert.ok(!localSearch.some((row) => row.name === localOnly));
    const reason = await caller.createExpenseReason({
      name: "Catálogo " + id,
      confirmSimilar: true,
    });
    assert.equal(reason.kind, "created");
    const catalogExpense = await caller.createExpense({
      ...input,
      reasonId: reason.reason.id,
      reasonText: undefined,
    });
    const linked = await db.expense.findUniqueOrThrow({ where: { id: catalogExpense.id } });
    assert.equal(linked.reasonId, reason.reason.id);
    const linkedPayables = await caller.payables({ expenseId: linked.id });
    assert.equal(linkedPayables.rows[0]?.reason, reason.reason.name);
    const listedExpenses = await caller.expenses({ supplier: input.supplierName });
    assert.equal(
      listedExpenses.rows.find((row) => row.id === linked.id)?.reason,
      reason.reason.name,
    );
    for (const invalid of [
      { ...input, reasonId: reason.reason.id },
      { ...input, reasonText: undefined },
      { ...input, reasonText: undefined, reasonId: randomUUID() },
    ]) {
      const response = await callHttpMutation({
        path: "finance.createExpense",
        body: invalid,
        staffUser,
      });
      assert.equal(response.status, 400);
    }
    assert.equal(record.installments.length, 1);
    assert.equal(await db.supplier.count({ where: { name: input.supplierName } }), 1);
  } finally {
    await db.payableInstallment.deleteMany({ where: { expense: { createdById: id } } });
    await db.expense.deleteMany({ where: { createdById: id } });
    await db.expenseReason.deleteMany({ where: { name: "Catálogo " + id } });
    await db.supplier.deleteMany({ where: { name: input.supplierName } });
    await db.user.delete({ where: { id } });
  }
});

void it("requires a confirmation ID for paid purchases and rejects a forged author or invalid payment date", async () => {
  const body = {
    supplierName: "Transporte da compra paga",
    reasonText: "Entrega",
    amountCents: 3500,
    competence: "2026-11",
    dueDate: "2026-11-30",
    cashPaidOn: "2026-11-27",
  };
  const path = "finance.createExpense";
  const command = { ...body, commandId: randomUUID() };
  const anonymous = await callHttpMutation({ path, body: command, staffUser: null });
  assert.equal(anonymous.status, 401);
  const unconfirmed = "Informe o identificador da confirmação.";
  for (const [invalid, reason, fieldErrors] of [
    [body, /^Informe o identificador da confirmação\.$/, { commandId: [unconfirmed] }],
    [{ ...command, createdById: randomUUID() }, /createdById/, {}],
    [
      { ...command, cashPaidOn: "2026-11-31" },
      /^Data inválida\.$/,
      { cashPaidOn: ["Data inválida."] },
    ],
  ] as const) {
    const response = await callHttpMutation({ path, body: invalid, staffUser: ADMIN });
    assert.equal(response.status, 400);
    const payload = (await response.json()) as {
      error: { json: { message: string; data: { zodError: { fieldErrors: object } } } };
    };
    assert.match(payload.error.json.message, reason);
    assert.deepEqual(payload.error.json.data.zodError.fieldErrors, fieldErrors);
  }
});

void it("blocks equivalent names even when two staff requests create them concurrently", async () => {
  const suffix = randomUUID();
  const names = [`Manutenção  ${suffix}`, ` manutencao ${suffix} `];
  try {
    const create = (name: string, staffUser: typeof ADMIN | null): Promise<Response> =>
      callHttpMutation({
        path: "finance.createExpenseReason",
        body: { name, confirmSimilar: true },
        staffUser,
      });
    const anonymous = await create(names[0]!, null);
    assert.equal(anonymous.status, 401);
    const responses = await Promise.all(names.map((name) => create(name, ADMIN)));
    const results = await Promise.all(
      responses.map(async (response) => {
        assert.equal(response.status, 200);
        const payload = (await response.json()) as {
          result: { data: { json: { kind: string; reason: { id: string } } } };
        };
        return payload.result.data.json;
      }),
    );
    assert.deepEqual(results.map((result) => result.kind).toSorted(), ["created", "duplicate"]);
    assert.equal(results[0]!.reason.id, results[1]!.reason.id);
    const finance = createCaller(contextFor(ADMIN)).finance;
    const equivalent = await finance.createExpenseReason({ name: names[1]! });
    assert.equal(equivalent.kind, "duplicate");
    assert.equal(equivalent.reason.id, results[0]!.reason.id);
    const forced = await finance.createExpenseReason({
      name: names[0]!.toUpperCase(),
      confirmSimilar: true,
    });
    assert.equal(forced.kind, "duplicate");
    assert.equal(await db.expenseReason.count({ where: { name: { contains: suffix } } }), 1);
  } finally {
    await db.expenseReason.deleteMany({ where: { name: { contains: suffix } } });
  }
});

void it("suggests a misspelling and requires confirmation before registering a similar reason", async () => {
  const marker = randomUUID().slice(0, 6);
  const name = `Manutenção ${marker}`;
  const typo = `Manutencaoo ${marker}`;
  const qualified = `${name} predial`;
  const finance = createCaller(contextFor(ADMIN)).finance;
  try {
    const original = await finance.createExpenseReason({ name, confirmSimilar: true });
    assert.equal(original.kind, "created");
    const searchResults = await finance.expenseReasons({ query: typo });
    assert.ok(searchResults.some((row) => row.id === original.reason.id));
    for (const candidate of [typo, qualified]) {
      const review = await finance.createExpenseReason({ name: candidate });
      assert.equal(review.kind, "similar");
      assert.ok(review.reasons.some((row) => row.id === original.reason.id));
      assert.equal(await db.expenseReason.count({ where: { name: candidate } }), 0);
    }
    const confirmed = await finance.createExpenseReason({ name: qualified, confirmSimilar: true });
    assert.equal(confirmed.kind, "created");
    assert.notEqual(confirmed.reason.id, original.reason.id);
  } finally {
    await db.expenseReason.deleteMany({ where: { name: { contains: marker } } });
  }
});

void it("records an October purchase once with its three monthly payables", async () => {
  const id = randomUUID();
  const staffUser = { ...ADMIN, id, email: `expense-${id}@example.test` };
  const input = {
    supplierName: `Fornecedor ${id}`,
    reasonText: "Material de aula",
    amountCents: 10000,
    competence: "2026-10",
    dueDate: "2026-10-31",
    installmentCount: 3,
  };
  const create = (body: typeof input): Promise<Response> =>
    callHttpMutation({ path: "finance.createExpense", body, staffUser });
  await db.user.create({ data: staffUser });
  try {
    for (const invalid of [
      { ...input, installmentCount: 0 },
      { ...input, installmentCount: 2.5 },
      { ...input, installmentCount: 121 },
      { ...input, amountCents: 2 },
      { ...input, dueDate: "9999-12-31" },
    ]) {
      const invalidResponse = await create(invalid);
      assert.equal(invalidResponse.status, 400);
    }
    const response = await create(input);
    assert.equal(response.status, 200);
    const payload = (await response.json()) as { result: { data: { json: { id: string } } } };
    const expenseId = payload.result.data.json.id;
    const finance = createCaller(contextFor(staffUser)).finance;
    const { rows: purchases } = await finance.expenses({ supplier: input.supplierName });
    assert.deepEqual(
      purchases.map((row) => [row.id, row.competence, row.amountCents]),
      [[expenseId, "2026-10-01", 10000]],
    );
    const { rows } = await finance.payables({ expenseId });
    assert.deepEqual(
      rows.map((row) => [row.dueDate, row.amountCents, row.openCents, row.competence]),
      [
        ["2026-10-31", 3333, 3333, "2026-10-01"],
        ["2026-11-30", 3333, 3333, "2026-10-01"],
        ["2026-12-31", 3334, 3334, "2026-10-01"],
      ],
    );
  } finally {
    await db.payableInstallment.deleteMany({ where: { expense: { createdById: id } } });
    await db.expense.deleteMany({ where: { createdById: id } });
    await db.supplier.deleteMany({ where: { name: input.supplierName } });
    await db.user.delete({ where: { id } });
  }
});

void it("requires a session for listing queries and serializes paginated results", async () => {
  for (const path of ["finance.expenses", "finance.payables", "finance.expenseFilterOptions"]) {
    const body = path.endsWith("Options") ? { field: "reason", query: "" } : {};
    const anonymous = await callHttpQuery({ path, body, staffUser: null });
    assert.equal(anonymous.status, 401);
  }
  const response = await callHttpQuery({
    path: "finance.payables",
    body: { supplier: randomUUID(), status: "quitadas" },
  });
  assert.equal(response.status, 200);
  const payload = (await response.json()) as {
    result: {
      data: { json: Awaited<ReturnType<ReturnType<typeof createCaller>["finance"]["payables"]>> };
    };
  };
  assert.deepEqual(payload.result.data.json, {
    page: 1,
    pageCount: 1,
    pageSize: 25,
    total: 0,
    rows: [],
  });
  const invalid = await callHttpQuery({
    path: "finance.payables",
    body: { dueFrom: "2026-11-02", dueTo: "2026-11-01" },
  });
  assert.equal(invalid.status, 400);
});

void it("requires the payment author's session and refuses client-supplied authorship", async () => {
  const body = {
    paymentId: randomUUID(),
    method: "PIX",
    paidOn: "2026-11-25",
    allocations: [{ installmentId: randomUUID(), amountCents: 40000 }],
  };
  const path = "finance.recordSupplierPayment";
  const anonymousPayment = await callHttpMutation({ path, body, staffUser: null });
  assert.equal(anonymousPayment.status, 401);
  const forged = await callHttpMutation({
    path,
    body: { ...body, createdById: randomUUID() },
    staffUser: ADMIN,
  });
  assert.equal(forged.status, 400);
  assert.match(await forged.text(), /createdById/);
  const anonymousHistory = await callHttpQuery({
    path: "finance.supplierPaymentHistory",
    body: { installmentId: body.allocations[0]!.installmentId },
    staffUser: null,
  });
  assert.equal(anonymousHistory.status, 401);
});

void it("requires an administrative session and a reason to reverse a supplier payment", async () => {
  const path = "finance.reverseSupplierPayment";
  const body = { paymentId: randomUUID(), reason: "Pagamento duplicado" };
  for (const [staffUser, status] of [
    [null, 401],
    [{ ...ADMIN, role: "TEACHER" }, 403],
  ] as const) {
    const response = await callHttpMutation({ path, body, staffUser });
    assert.equal(response.status, status);
  }
  for (const [invalid, field] of [
    [{ ...body, reason: "  " }, /reason/],
    [{ ...body, createdById: ADMIN.id }, /createdById/],
    [{ ...body, occurredOn: "2000-01-01" }, /occurredOn/],
  ] as const) {
    const response = await callHttpMutation({ path, body: invalid, staffUser: ADMIN });
    assert.equal(response.status, 400);
    assert.match(await response.text(), field);
  }
});

void it("requires an administrative session to change a recurrence", async () => {
  const response = await callHttpMutation({
    path: "finance.changeExpenseRecurrence",
    body: { expenseId: randomUUID(), action: "end", competence: "2026-08" },
    staffUser: null,
  });
  assert.equal(response.status, 401);
});
