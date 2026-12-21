import { randomUUID } from "node:crypto";
import type { TransactionClient } from "@lazuli/db";

export async function restructureFixture(database: TransactionClient): Promise<{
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
      payer: { create: { name: "Pagador do remanejamento" } },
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
