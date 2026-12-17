import assert from "node:assert/strict";
import { it } from "node:test";
import { randomUUID } from "node:crypto";
import { db } from "@lazuli/db";
import { finance } from "../../src/finance/index.js";
import { ADMIN } from "../support/finance-test-support.js";
import {
  paymentFixture,
  cleanPaymentOperations,
  PAYMENT_NOW,
} from "../support/payment-operation.js";
import { Aliases, createAliasBook, directory } from "../../src/assistant/aliases.js";
import { interventions } from "../../src/assistant/sources/interventions.js";
import { agreements } from "../../src/assistant/sources/agreement-summary.js";
import { readSource } from "../../src/assistant/sources/index.js";
import { subject } from "./subject.js";

import { limit, SourceError } from "../../src/assistant/sources/contract.js";

void it("keeps one event per agreement and reads only the affected installments", async (test) => {
  const prefix = "Assistant agreement history ";
  const { installmentId, payerId, contractId } = await paymentFixture(prefix);
  const user = await db.user.create({
    data: {
      id: randomUUID(),
      role: "ADMIN",
      email: randomUUID() + "@example.test",
      name: "Negociante Inativo",
      deletedAt: PAYMENT_NOW,
      isEnabled: false,
    },
  });
  test.after(async () => {
    await db.installmentAgreement.deleteMany({ where: { installmentId } });
    await db.user.delete({ where: { id: user.id } });
    await cleanPaymentOperations(prefix);
  });
  const data = {
    installmentId,
    commandFingerprint: "test",
    effectiveDate: PAYMENT_NOW,
    previousDueDate: new Date("2026-01-31"),
    previousChargesCents: 0,
    reductionCents: 0,
    previousBalanceCents: 100000,
    actorId: user.id,
    actorName: "Nome Histórico",
    reason: "private",
  };
  await db.installmentAgreement.createMany({
    data: [
      { ...data, commandId: randomUUID() },
      { ...data, commandId: randomUUID() },
    ],
  });
  const summary = subject({ nome: "lista_acordos", paths: [...agreements.paths] });
  const list = subject({
    nome: "lista_parcelas_acordos",
    paths: ["finance.listContracts", "finance.installments"],
  });
  await list.check("motivo", true);
  await test.test("uses the ledger payer eligibility with and without a payer filter", async () => {
    const removed = await paymentFixture(prefix);
    const exclusive = await db.user.create({
      data: {
        id: randomUUID(),
        role: "ADMIN",
        email: randomUUID() + "@example.test",
        name: "Renata Ferraz",
        isEnabled: false,
        deletedAt: PAYMENT_NOW,
      },
    });
    await db.installmentAgreement.create({
      data: {
        ...data,
        installmentId: removed.installmentId,
        commandId: randomUUID(),
        actorId: exclusive.id,
        actorName: exclusive.name,
      },
    });
    try {
      await db.payer.update({ where: { id: removed.payerId }, data: { deletedAt: PAYMENT_NOW } });
      const period = { de: "2026-09-30", ate: "2026-09-30" };
      list.token(payerId, "PAGADOR");
      list.token(removed.payerId, "PAGADOR");
      const all = await list.read(period);
      for (const id of [payerId, removed.payerId]) {
        const page = await finance(db, ADMIN.id).installments(
          { view: "all", page: 1, pageSize: 25, payerId: id },
          PAYMENT_NOW,
        );
        assert.equal(page.view, "all");
        const pagador = list.token(id);
        const filtered = await list.read({ ...period, pagador });
        assert.deepEqual(
          filtered.rows,
          all.rows.filter((row) => row.pagador === pagador),
        );
        assert.deepEqual(
          new Set(filtered.rows.map((row) => row.parcela)),
          new Set(page.rows.map((row) => list.token(row.installmentId))),
        );
      }
      assert.equal(all.total, 2);
      const aliases = new Aliases(createAliasBook(), await directory(db, [agreements]));
      assert.match(
        aliases.mask("quantos acordos foram feitos por renata ferraz?"),
        /^quantos acordos foram feitos por (?:COLABORADOR|PESSOA_NAO_LOCALIZADA)_\d+\?$/u,
      );
    } finally {
      await db.installmentAgreement.deleteMany({ where: { installmentId: removed.installmentId } });
      await db.user.delete({ where: { id: exclusive.id } });
    }
  });
  await test.test("avoids summing the same balance twice", async () => {
    const result = await list.read({ pagador: list.token(payerId, "PAGADOR") });
    const page = await finance(db, ADMIN.id).installments(
      { view: "all", page: 1, pageSize: 25, payerId },
      PAYMENT_NOW,
    );
    assert.equal(page.view, "all");
    assert.equal(new Set(result.rows.map((row) => row.parcela)).size, page.total);
    assert.equal(result.total, 2);
    const totals = await summary.read({ pagador: summary.token(payerId, "PAGADOR") });
    assert.equal(totals.total, 2);
    assert.equal(
      totals.rows.reduce((sum, row) => sum + Number(row.saldo_reais), 0),
      result.rows[0]?.saldo_reais,
    );
    assert.equal(
      result.rows.reduce((sum, row) => sum + Number(row.acordado_reais), 0),
      2000,
    );
    assert.ok(!JSON.stringify(result).includes("private"));
  });
  await test.test(
    "sums negotiated principal and discounts once per selected installment",
    async () => {
      const { orderId, dueDate } = await db.installment.findUniqueOrThrow({
        where: { id: installmentId },
      });
      const second = await db.installment.create({
        data: { orderId, sequenceNumber: 2, dueDate, amountCents: 60000 },
      });
      const agreement = await db.contractRenegotiation.create({
        data: {
          contractId,
          commandId: randomUUID(),
          fingerprint: "fixture",
          actorId: user.id,
          actorName: user.name,
          reason: "private",
          snapshot: {},
          effectiveDate: PAYMENT_NOW,
          newAmountCents: 50000,
          reductionCents: 60000,
          installmentCount: 2,
          adjustments: {
            create: [
              { installmentId, type: "CORRECTION", amountCents: -50000, reason: "private" },
              {
                installmentId: second.id,
                type: "CORRECTION",
                amountCents: -10000,
                reason: "private",
              },
            ],
          },
        },
      });
      try {
        const result = await list.read({
          tipo_acordo: "contrato",
          pagador: list.token(payerId, "PAGADOR"),
        });
        assert.equal(result.total, 2);
        const totals = await summary.read({
          tipo_acordo: "contrato",
          pagador: summary.token(payerId, "PAGADOR"),
        });
        assert.equal(totals.total, 1);
        assert.equal(totals.rows[0]?.parcelas, 2);
        assert.equal(totals.rows[0]?.acordado_reais, 1000);
        assert.equal(totals.rows[0]?.desconto_reais, 600);
        assert.equal(
          result.rows.reduce((sum, row) => sum + Number(row.acordado_reais), 0),
          1000,
        );
        assert.equal(
          result.rows.reduce((sum, row) => sum + Number(row.desconto_reais), 0),
          600,
        );
        assert.equal(
          result.rows.reduce((sum, row) => sum + Number(row.anterior_reais), 0),
          1600,
        );
      } finally {
        await db.installmentAdjustment.deleteMany({ where: { renegotiationId: agreement.id } });
        await db.contractRenegotiation.delete({ where: { id: agreement.id } });
        await db.installment.delete({ where: { id: second.id } });
      }
    },
  );
  await test.test("keeps the disabled staff identity for school records only", async () => {
    const { studentId } = await db.contract.findUniqueOrThrow({ where: { id: contractId } });
    await db.user.update({ where: { id: user.id }, data: { deletedAt: null } });
    const record = await db.pedagogicalIntervention.create({
      data: {
        studentId,
        responsibleId: user.id,
        recordedById: user.id,
        title: "Test",
        treatment: "Test",
        performedOn: PAYMENT_NOW,
      },
    });
    try {
      const aliases = new Aliases(
        createAliasBook(),
        await directory(db, [interventions, agreements]),
      );
      const staff = aliases.token(user.id);
      aliases.book.reads.set("r1", new Set([staff]));
      assert.equal(aliases.deliver(staff).text, user.name);
      assert.equal(aliases.mask(user.name), staff);
      const actor = aliases.token(user.id, "negociador");
      aliases.book.reads.set("r2", new Set([actor]));
      assert.notEqual(actor, staff);
      assert.equal(aliases.deliver(actor).text, "Ex-colaborador");
      assert.deepEqual(aliases.personIds(actor), [user.id]);
      const reply = await readSource(
        { ...summary.session("ADMIN"), references: aliases },
        { nome: agreements.key, filtros: { negociador: staff } },
      );
      assert.equal(reply.status, "feedback");
      assert.match(reply.message, /Sem acesso/u);
    } finally {
      await db.pedagogicalIntervention.delete({ where: { id: record.id } });
      await db.user.update({ where: { id: user.id }, data: { deletedAt: PAYMENT_NOW } });
    }
  });
  await test.test("masks disabled actors and former names regardless of case", async () => {
    const aliases = new Aliases(createAliasBook(), await directory(db, [agreements]));
    for (const name of ["negociante inativo", "NOME HISTÓRICO", "desconhecido silva"]) {
      assert.ok(
        !aliases
          .mask("negociador " + name)
          .toLowerCase()
          .includes(name.toLowerCase()),
      );
    }
    assert.match(
      aliases.mask("negociador desconhecido fez quantos acordos?"),
      /^negociador PESSOA_NAO_LOCALIZADA_\d+ fez quantos acordos\?$/u,
    );
    assert.ok(!aliases.deliver(aliases.token(user.id)).text.includes(user.name));
  });
  await test.test(
    "fails closed when historical negotiator names exceed the directory bound",
    async () => {
      const rows = Array.from({ length: limit + 1 }, (_value, index) => ({
        ...data,
        commandId: randomUUID(),
        actorName: "Historical " + String(index),
      }));
      await db.installmentAgreement.createMany({ data: rows });
      try {
        await assert.rejects(directory(db, [agreements]), SourceError);
      } finally {
        await db.installmentAgreement.deleteMany({
          where: { installmentId, actorName: { startsWith: "Historical " } },
        });
      }
    },
  );
  await test.test("does not read unrelated installments beyond the source limit", async () => {
    const { orderId, dueDate } = await db.installment.findUniqueOrThrow({
      where: { id: installmentId },
    });
    await db.installment.createMany({
      data: Array.from({ length: limit }, (_value, index) => ({
        orderId,
        sequenceNumber: index + 2,
        dueDate,
        amountCents: 100,
      })),
    });
    const result = await list.read({ de: "2026-09-30", ate: "2026-09-30" });
    assert.equal(result.total, 2);
  });
});
