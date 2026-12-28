import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { db, type TransactionClient } from "@lazuli/db";
import {
  readContractDraftTerms,
  readStudentSummary,
} from "../../src/finance/internal/student-summary.js";
import { rolledBack, siblingsFixture } from "../support/termination-fixture.js";

void after(() => db.$disconnect());

const now = new Date("2026-03-15T15:00:00Z");
type Stay = { name: string; from: string; to?: string };
type World = {
  tx: TransactionClient;
  /** Its class is open since January, and is on record as `Turma de hoje`. */
  current: string;
  /** A contract with an enrollment of its own, and the classes in it. */
  contract: (period: { from: string; to: string }, stays: Stay[]) => Promise<string>;
  /** What the file prints, which the screen says beforehand too. */
  printed: (contractId: string) => Promise<string | null>;
};

async function world(work: (input: World) => Promise<void>): Promise<void> {
  await rolledBack(async (tx) => {
    const { studentId, contractId, enrollmentId, classId, payerId } = await siblingsFixture(tx);
    const { id: _id, ...room } = await tx.class.update({
      where: { id: classId },
      data: { portalClassName: "Turma de hoje" },
      select: {
        id: true,
        capacity: true,
        format: true,
        scheduleType: true,
        semesterId: true,
        teacherId: true,
        year: true,
      },
    });
    const {
      stage: {
        track: { productLineId },
      },
    } = await tx.pedagogicalProgress.findFirstOrThrow({
      where: { enrollmentId },
      select: { stage: { select: { track: { select: { productLineId: true } } } } },
    });
    /** A track of its own: two open classes of one track are not allowed. */
    const studying = async (
      startDate: Date,
    ): Promise<{ create: { stageId: string; startDate: Date } }> => {
      const { id } = await tx.stage.create({
        data: {
          name: "Estágio",
          internalCode: "1",
          sequence: 1,
          track: { create: { productLineId, name: randomUUID() } },
        },
      });
      return { create: { stageId: id, startDate } };
    };
    const register = async (links: string[]): Promise<string> => {
      const { id } = await tx.registration.create({
        data: {
          studentId,
          enrollments: { create: links.map((link) => ({ enrollmentId: link })) },
        },
      });
      return id;
    };
    const link = async (contract: string, links: string[]): Promise<void> => {
      await tx.contract.update({
        where: { id: contract },
        data: { registrationId: await register(links) },
      });
    };
    await link(contractId, [enrollmentId]);
    await work({
      tx,
      current: contractId,
      contract: async ({ from, to }, stays) => {
        const links: string[] = [];
        for (const { name, from: entry, to: exit } of stays) {
          const { id } = await tx.class.create({
            data: { ...room, internalCode: randomUUID().slice(0, 12), portalClassName: name },
          });
          const stay = await tx.enrollment.create({
            data: {
              studentId,
              classId: id,
              entryDate: new Date(entry),
              ...(!exit && { progressRecords: await studying(new Date(entry)) }),
              ...(exit && { exitDate: new Date(exit), exitReason: "TRANSFERRED" }),
            },
          });
          links.push(stay.id);
        }
        const { id } = await tx.contract.create({
          data: {
            studentId,
            payerId,
            startsOn: new Date(from),
            endsOn: new Date(to),
            scholarshipPct: 100,
            scholarshipAgreement: "Convênio",
            baseMonthlyAmountCents: 30_000,
            monthlyAmountCents: 0,
          },
        });
        await link(id, links);
        return id;
      },
      printed: async (id) => {
        const { classLabel } = await readContractDraftTerms(tx, { studentId, contractId: id, now });
        const { contracts } = await readStudentSummary(tx, { studentId, now });
        const shown = contracts.find((row) => row.id === id);
        assert.equal(shown?.draftTerms?.classLabel, classLabel);
        return classLabel;
      },
    });
  });
}

void test("a renewal prints the class chosen for it, with the one of today still open", async () => {
  await world(async ({ current, contract, printed }) => {
    const next = await contract({ from: "2026-05-02", to: "2027-01-10" }, [
      { name: "Turma da renovação", from: "2026-05-02" },
    ]);
    assert.equal(await printed(next), "Turma da renovação");
    assert.equal(await printed(current), "Turma de hoje");
    // The class may start after the period does.
    const late = await contract({ from: "2027-02-01", to: "2027-12-10" }, [
      { name: "Turma que começa depois", from: "2027-02-22" },
    ]);
    assert.equal(await printed(late), "Turma que começa depois");
  });
});

void test("a renewal without a class asks for one, and never prints the class of today", async () => {
  await world(async ({ contract, printed }) => {
    assert.equal(await printed(await contract({ from: "2026-05-02", to: "2027-01-10" }, [])), null);
  });
});

void test("who changed class in the middle has the one of today, and at the end the last one", async () => {
  const stays = [
    { name: "Primeira turma", from: "2026-02-01", to: "2026-03-01" },
    { name: "Segunda turma", from: "2026-03-01", to: "2026-04-10" },
    { name: "Terceira turma", from: "2026-04-10" },
  ];
  await world(async ({ contract, printed }) => {
    const going = await contract({ from: "2026-02-01", to: "2026-12-10" }, stays);
    assert.equal(await printed(going), "Segunda turma");
  });
});

void test("a contract that is over prints its own class, also when the student left it before the end", async () => {
  await world(async ({ contract, printed }) => {
    const over = await contract({ from: "2025-02-01", to: "2025-12-10" }, [
      { name: "Turma antiga", from: "2025-02-01", to: "2025-06-30" },
      { name: "Última turma de 2025", from: "2025-06-30", to: "2025-11-30" },
    ]);
    assert.equal(await printed(over), "Última turma de 2025");
  });
});

void test("a contract from before enrollments existed keeps the only class of that day", async () => {
  await world(async ({ tx, current, contract, printed }) => {
    const other = await contract({ from: "2026-02-01", to: "2026-04-10" }, [
      { name: "Outra turma", from: "2026-04-01" },
    ]);
    await tx.contract.update({ where: { id: current }, data: { registrationId: null } });
    assert.equal(await printed(current), "Turma de hoje");
    assert.equal(await printed(other), "Outra turma");
    // With two on the same day nobody can tell which one it is.
    await tx.enrollment.updateMany({
      where: { class: { portalClassName: "Outra turma" } },
      data: { entryDate: new Date("2026-02-01") },
    });
    assert.equal(await printed(current), null);
  });
});
