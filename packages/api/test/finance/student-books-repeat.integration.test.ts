import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { db } from "@lazuli/db";
import { plus } from "../support/ledger-sales.js";
import { ledgerPage, newCharge } from "../support/ledger-scenario.js";
import { now, scenario, type Scene } from "../support/restructure-scenario.js";

const TODAY = "2026-01-30";
const SOON = "2026-02-28";
const COMPETENCES = ["ORAL", "LISTENING", "WRITTEN", "PARTICIPATION"] as const;
void after(() => db.$disconnect());

type Books = { current: string; next: string };
type Student = {
  scene: Scene;
  studentId: string;
  /** A class of another track, whose stage ends on the given day, and its two books. */
  enter: (endsOn: string) => Promise<Books & { assess: (input: Assessment) => Promise<void> }>;
  sell: (stageId: string) => Promise<void>;
  /** What the list of enrollments says of each class, by the book that comes next. */
  queue: () => Promise<Record<string, string>>;
  suggested: () => Promise<string | null>;
  needed: () => Promise<(string | null)[]>;
};
type Assessment = {
  /** Each competence in the two blocks, and the recovery of the first one. */
  scores?: { oral: number; rest?: number; recovery?: number };
  decision?: "APPROVED" | "REPEAT";
};

async function student(work: (input: Student) => Promise<void>): Promise<void> {
  await scenario({ lines: [["2026-02-10", 30_000]] }, async (scene) => {
    const { tx, service, contractId } = scene;
    const contract = await tx.contract.findUniqueOrThrow({ where: { id: contractId } });
    const { studentId } = contract;
    await tx.contract.update({
      where: { id: contractId },
      data: { startsOn: new Date("2026-01-01"), endsOn: new Date("2026-12-31") },
    });
    const { id: staffId } = await tx.user.findFirstOrThrow({ where: { name: "Remanejamento" } });
    // Far from seeded periods, which would collide with the no-overlap constraint.
    const semester = await tx.period.create({
      data: {
        name: randomUUID(),
        startDate: new Date("2035-07-01"),
        endDate: new Date("2035-12-31"),
      },
    });
    const enter: Student["enter"] = async (endsOn) => {
      const key = randomUUID();
      const product = await tx.productLine.create({
        data: {
          key,
          name: key,
          tracks: {
            create: {
              name: key,
              stages: {
                create: [1, 2].map((sequence) => ({
                  name: `Livro ${sequence} ${key}`,
                  internalCode: `L${sequence}`,
                  sequence,
                })),
              },
            },
          },
        },
        include: { tracks: { include: { stages: { orderBy: { sequence: "asc" } } } } },
      });
      const [current, next] = product.tracks[0]!.stages.map(({ id }) => id) as [string, string];
      const room = await tx.class.create({
        data: {
          internalCode: key.slice(0, 20),
          portalClassName: key,
          teacherId: staffId,
          scheduleType: "REGULAR",
          format: "IN_PERSON",
          sharedStageId: current,
          semesterId: semester.id,
          year: 2026,
          capacity: 8,
        },
      });
      await tx.stagePlan.create({
        data: {
          classId: room.id,
          stageId: current,
          plannedStartOn: new Date("2026-01-01"),
          plannedEndOn: new Date(endsOn),
          createdById: staffId,
        },
      });
      const { progressRecords } = await tx.enrollment.create({
        data: {
          studentId,
          classId: room.id,
          entryDate: new Date("2026-01-01"),
          progressRecords: { create: { stageId: current, startDate: new Date("2026-01-01") } },
        },
        include: { progressRecords: true },
      });
      const assess = async ({ scores, decision }: Assessment): Promise<void> => {
        const graded = { assessedOn: new Date("2026-01-20"), recordedById: staffId };
        const blocks = (["BLOCK_ONE", "BLOCK_TWO"] as const).flatMap((phase) =>
          COMPETENCES.flatMap((competence) => {
            const score = competence === "ORAL" ? scores?.oral : scores?.rest;
            return score === undefined ? [] : [{ ...graded, phase, competence, score }];
          }),
        );
        const recovery =
          scores?.recovery === undefined
            ? []
            : [
                {
                  ...graded,
                  phase: "RECOVERY" as const,
                  competence: "ORAL" as const,
                  score: scores.recovery,
                },
              ];
        const { id } = await tx.stageAssessment.create({
          data: {
            studentId,
            stageId: current,
            startedOn: new Date("2026-01-01"),
            createdById: staffId,
            ...(decision && { decision, confirmedAt: now, confirmedById: staffId }),
            grades: { create: [...blocks, ...recovery] },
          },
        });
        await tx.pedagogicalProgress.update({
          where: { id: progressRecords[0]!.id },
          data: { assessmentId: id },
        });
      };
      return { current, next, assess };
    };
    await work({
      scene,
      studentId,
      enter,
      sell: async (stageId) => {
        await tx.order.create({
          data: {
            kind: "MATERIAL",
            contractId,
            principalAmountCents: 10_000,
            startDate: new Date(TODAY),
            dueDay: 30,
            installmentCount: 1,
            installments: {
              create: { sequenceNumber: 1, amountCents: 10_000, dueDate: new Date(TODAY) },
            },
            material: {
              create: {
                stageId,
                name: "Livro",
                stageCode: "L",
                category: "ADULT",
                payment: "CASH",
                listPriceCents: 10_000,
                cashDiscountPct: 0,
                chargedAmountCents: 10_000,
                cardFeePct: 0,
                cardFeeCents: 0,
                quotedInstallments: 1,
                quotedInstallmentCents: 10_000,
              },
            },
          },
        });
      },
      queue: async () => {
        const { rows } = await service.listEnrollments({ page: 1, now, studentId });
        return Object.fromEntries(
          rows[0]!.materialOutlook.map(({ stageId, status }) => [stageId ?? "", status] as const),
        );
      },
      suggested: async () => {
        const { suggestedStageId } = await service.studentBooks({ studentId, now });
        return suggestedStageId;
      },
      needed: async () => {
        const { materialNeeds } = await service.studentSummary({ studentId, now });
        return materialNeeds.map(({ nextStage }) => nextStage);
      },
    });
  });
}

const low = { oral: 40, rest: 80 };
const cases: [string, { endsOn: string; repeats: boolean } & Assessment][] = [
  ["grades not enough at the end of the stage", { endsOn: TODAY, scores: low, repeats: true }],
  ["a repeat confirmed without any grade", { endsOn: TODAY, decision: "REPEAT", repeats: true }],
  ["the same grades the day before the end", { endsOn: "2026-01-31", scores: low, repeats: false }],
  [
    "an approval over the same grades",
    {
      endsOn: TODAY,
      scores: low,
      decision: "APPROVED",
      repeats: false,
    },
  ],
  [
    "a recovery that was enough",
    { endsOn: TODAY, scores: { ...low, recovery: 75 }, repeats: false },
  ],
  ["grades still missing", { endsOn: TODAY, scores: { oral: 40 }, repeats: false }],
];
for (const [name, { endsOn, repeats, ...assessment }] of cases)
  void test(`${name}: the sheet ${repeats ? "suggests no other book" : "suggests the next book"}, as the queue says`, async () => {
    await student(async ({ scene, studentId, enter, sell, queue, suggested, needed }) => {
      const { current, next, assess } = await enter(endsOn);
      await assess(assessment);
      assert.deepEqual(await queue(), { [next]: repeats ? "REPEAT" : "ACQUIRE" });
      // Whoever does not have the book in use needs that one, repeating or not.
      assert.equal(await suggested(), current);
      await sell(current);
      assert.equal(await suggested(), repeats ? null : next);
      const needs = await needed();
      assert.equal(needs.length, repeats ? 0 : 1);
      // A suggestion is no rule: the next book is still sold to whoever asks for it.
      const page = await ledgerPage(scene, studentId);
      const prices = await scene.service.readMaterialPrice();
      const charge = newCharge({
        kind: "MATERIAL",
        description: "Livro 2",
        enrollmentId: page.ledger.enrollments[0]!.id,
      });
      await page.save(plus(page.ledger, charge), {
        books: [
          {
            stageIds: [next],
            chargeIds: [charge.id],
            seenPriceCents: prices?.adult.cashCents ?? null,
          },
        ],
      });
      assert.deepEqual(await queue(), { [next]: repeats ? "REPEAT" : "AWAITING_PAYMENT" });
    });
  });

void test("with two classes, the book suggested is the one to buy and not the one of the class that repeats", async () => {
  await student(async ({ enter, sell, queue, suggested, needed }) => {
    const repeated = await enter(TODAY);
    await repeated.assess({ scores: low });
    const going = await enter(SOON);
    await sell(repeated.current);
    await sell(going.current);
    assert.deepEqual(await queue(), { [repeated.next]: "REPEAT", [going.next]: "ACQUIRE" });
    assert.equal(await suggested(), going.next);
    const needs = await needed();
    assert.equal(needs.length, 1);
  });
});
