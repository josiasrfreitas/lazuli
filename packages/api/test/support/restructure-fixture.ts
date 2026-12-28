import { randomUUID } from "node:crypto";
import type { TransactionClient } from "@lazuli/db";
import { nearestContractUnits } from "@lazuli/domain";

export async function restructureFixture(
  database: TransactionClient,
  /** Someone who already pays for another student; a new payer without it. */
  payer?: { id: string },
): Promise<{
  contractId: string;
  studentId: string;
  payerId: string;
  orderId: string;
  installmentId: string;
}> {
  const installmentId = randomUUID();
  const orderId = randomUUID();
  const contract = await database.contract.create({
    data: {
      student: { create: { fullName: "Remanejamento", status: "ACTIVE" } },
      payer: payer ? { connect: payer } : { create: { name: "Pagador do remanejamento" } },
      commandId: randomUUID(),
      commandFingerprint: "fixture",
      agreedOn: new Date("2025-01-01"),
      durationMonths: 4,
      monthlyAmountCents: 10001,
      baseMonthlyAmountCents: 10001,
      tuitionCeilingCents: 10001,
      maximumDiscountPct: 20,
      cancellationFeePct: 30,
      standardPunctualityDiscountPct: 0,
      startsOn: new Date("2025-01-01"),
      endsOn: new Date("2025-05-01"),
      punctualityDiscountPct: 0,
      interestRatePctMonthly: 0,
      orders: {
        create: {
          id: orderId,
          kind: "TUITION",
          principalAmountCents: 10_001,
          startDate: new Date("2025-01-01"),
          installmentCount: 1,
          firstDueDate: new Date("2025-02-10"),
          dueDay: 10,
          installments: {
            create: {
              id: installmentId,
              sequenceNumber: 1,
              dueDate: new Date("2025-02-10"),
              amountCents: 10_001,
            },
          },
        },
      },
    },
  });
  return {
    contractId: contract.id,
    studentId: contract.studentId,
    payerId: contract.payerId,
    orderId,
    installmentId,
  };
}

/** Replaces the fixture's only installment with the given due dates and amounts, in that order. */
export async function scheduleFixture(
  database: TransactionClient,
  input: {
    contractId: string;
    orderId: string;
    installmentId: string;
    lines: [string, number][];
    interestPct?: number;
    discountPct?: number;
    term?: [string, string];
  },
): Promise<string[]> {
  const {
    contractId,
    orderId,
    installmentId,
    lines,
    interestPct = 0,
    discountPct = 0,
    term,
  } = input;
  await database.contract.update({
    where: { id: contractId },
    data: {
      interestRatePctMonthly: interestPct,
      punctualityDiscountPct: discountPct,
      ...(term && {
        startsOn: new Date(term[0]),
        endsOn: new Date(term[1]),
        durationMonths: nearestContractUnits({ start: term[0], end: term[1] }),
      }),
    },
  });
  await database.installment.delete({ where: { id: installmentId } });
  const rows = lines.map(([dueDate, amountCents], index) => ({
    id: randomUUID(),
    orderId,
    sequenceNumber: index + 1,
    dueDate: new Date(dueDate),
    amountCents,
  }));
  await database.installment.createMany({ data: rows });
  await database.order.update({
    where: { id: orderId },
    data: {
      principalAmountCents: rows.reduce((sum, row) => sum + row.amountCents, 0),
      installmentCount: rows.length,
      firstDueDate: rows[0]!.dueDate,
    },
  });
  return rows.map((row) => row.id);
}
