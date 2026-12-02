import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, it } from "node:test";
import {
  createCaller,
  downloadSupplierPaymentProof,
  receiveSupplierPaymentProof,
} from "@lazuli/api";
import { db } from "@lazuli/db";
import { getStorage, type StoredFile, type StoredFileReference } from "@lazuli/storage";
import { ADMIN, contextFor } from "../support/finance-test-support.js";

void after(() => db.$disconnect());

const origin = "http://lazuli.test";
const fileName = "pix.pdf";
const contents = "%PDF-1.7\nComprovante de teste";

function upload(body = contents, requestOrigin = origin): Request {
  const metadata = {
    fileName,
    contentType: "application/pdf",
    byteLength: Buffer.byteLength(body),
  };
  return new Request(origin, {
    method: "POST",
    headers: {
      origin: requestOrigin,
      "Content-Type": metadata.contentType,
      "X-Upload-Metadata": encodeURIComponent(JSON.stringify(metadata)),
    },
    body,
  });
}

async function status(pending: Promise<Response>): Promise<number> {
  const response = await pending;
  return response.status;
}

void it("shares one authorized proof after failed and competing uploads to a settled supplier payment", async (test) => {
  const id = randomUUID();
  const staff = { ...ADMIN, id, email: `supplier-proof-${id}@example.test` };
  const ctx = contextFor(staff);
  const teacher = contextFor({ ...staff, role: "TEACHER" });
  const finance = createCaller(ctx).finance;
  const paymentId = randomUUID();
  const supplierName = `Oficina ${id}`;
  const files = new Map<string, StoredFile>();
  let unavailable = true;
  let interruptedAfterPut = false;
  const storage = getStorage();
  test.mock.method(storage, "put", (file: StoredFile & { key: string }) => {
    if (unavailable) throw new Error("Test storage unavailable");
    files.set(file.key, file);
    if (interruptedAfterPut) throw new Error("Test response lost after object write");
    return Promise.resolve({ bucket: "test-proofs", key: file.key });
  });
  test.mock.method(storage, "read", ({ key }: StoredFileReference) =>
    Promise.resolve(files.get(key)),
  );
  test.mock.method(storage, "remove", ({ key }: StoredFileReference) => {
    files.delete(key);
    return Promise.resolve();
  });

  await db.user.create({ data: staff });
  try {
    const { id: expenseId } = await finance.createExpense({
      supplierName,
      reasonText: "Manutenção",
      amountCents: 10000,
      installmentCount: 2,
      competence: "2026-11",
      dueDate: "2026-11-20",
    });
    const { rows } = await finance.payables({ expenseId });
    const allocations = rows.map(({ id: installmentId }) => ({ installmentId, amountCents: 5000 }));
    await finance.recordSupplierPayment({
      paymentId,
      paidOn: "2026-11-23",
      method: "PIX",
      allocations,
    });
    const send = (request = upload(), actor = ctx): Promise<Response> =>
      receiveSupplierPaymentProof(actor, { paymentId, request });
    assert.equal(await status(downloadSupplierPaymentProof(ctx, paymentId)), 404);
    assert.equal(await status(send()), 500);
    assert.equal(await db.supplierPaymentProof.count({ where: { paymentId } }), 0);
    unavailable = false;
    assert.equal(await status(send(upload(), teacher)), 403);
    assert.equal(await status(send(upload(contents, "http://other.test"))), 403);
    assert.equal(await status(send(upload("invalid"))), 400);
    interruptedAfterPut = true;
    assert.equal(await status(send()), 500);
    assert.equal(files.size, 1);
    assert.equal(await db.supplierPaymentProof.count({ where: { paymentId } }), 0);
    interruptedAfterPut = false;
    const results = await Promise.all([send(), send()]);
    assert.deepEqual(
      results.map((response) => response.status),
      [204, 204],
    );
    assert.equal(await status(send()), 204);
    assert.equal(await status(send(upload(contents + " different"))), 409);
    assert.equal(files.size, 1);
    assert.equal(
      await db.supplierPaymentProof.count({ where: { paymentId, uploadedById: id } }),
      1,
    );
    assert.equal(await db.supplierPayment.count({ where: { createdById: id } }), 1);
    const settled = await finance.payables({ expenseId });
    assert.deepEqual(
      settled.rows.map((row) => row.openCents),
      [0, 0],
    );
    await finance.reverseSupplierPayment({ paymentId, reason: "Reverter o grupo" });
    for (const row of rows) {
      const history = await finance.supplierPaymentHistory({ installmentId: row.id });
      assert.deepEqual(
        history.map((payment) => [payment.id, payment.proof, payment.totalCents]),
        [[paymentId, { fileName }, 10000]],
      );
      assert.deepEqual(
        history[0]?.allocations.map(({ installmentId, amountCents }) => ({
          installmentId,
          amountCents,
        })),
        allocations,
      );
    }
    assert.equal(await status(downloadSupplierPaymentProof(contextFor(null), paymentId)), 401);
    assert.equal(await status(downloadSupplierPaymentProof(teacher, paymentId)), 403);
    const authorized = await downloadSupplierPaymentProof(ctx, paymentId);
    assert.equal(authorized.headers.get("cache-control"), "private, no-store");
    assert.equal(authorized.headers.get("content-type"), "application/pdf");
    assert.equal(await authorized.text(), contents);
  } finally {
    await db.supplierPaymentReversal.deleteMany({ where: { paymentId } });
    await db.supplierPaymentProof.deleteMany({ where: { paymentId } });
    await db.supplierPaymentAllocation.deleteMany({ where: { paymentId } });
    await db.supplierPayment.deleteMany({ where: { id: paymentId } });
    await db.payableInstallment.deleteMany({ where: { expense: { createdById: id } } });
    await db.expense.deleteMany({ where: { createdById: id } });
    await db.supplier.deleteMany({ where: { name: supplierName } });
    await db.user.delete({ where: { id } });
  }
});
