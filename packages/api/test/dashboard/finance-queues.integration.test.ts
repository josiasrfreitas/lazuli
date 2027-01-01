import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, it } from "node:test";
import { createCaller, type Context } from "@lazuli/api";
import { db, type Prisma, type TransactionClient } from "@lazuli/db";
import { ADMIN, TEST_PREFIX, type DashboardCaller } from "../support/dashboard-test-support.js";
import { rolledBack } from "../support/termination-fixture.js";

// 23:30 of 2091-03-09 in São Paulo, already the 10th in UTC.
const NOW = new Date("2091-03-10T02:30:00Z");
const TODAY = "2091-03-09";
const LAST_DAY = "2091-05-08"; // Sixty days ahead.
const PAGE = 12;

void after(() => db.$disconnect());

type Kind = "renewals" | "materials";
type Group = Awaited<ReturnType<DashboardCaller["dashboard"]["pending"]>>;

/** The pages as the screen gets them; `structuredClone` drops the fields kept for the server. */
function pages(tx: TransactionClient): (kind: Kind, page: number) => Promise<Group> {
  const { dashboard } = createCaller({
    db: tx as object as Context["db"],
    now: NOW,
    staffUser: ADMIN,
  });
  return (kind, page) => dashboard.pending({ kind, page, pageSize: PAGE });
}

/** The queues are of the whole school: inside the rolled back transaction, only the fixture is. */
async function emptySchool(tx: TransactionClient): Promise<void> {
  await tx.student.updateMany({ where: { deletedAt: null }, data: { deletedAt: NOW } });
}

async function assertEmpty(read: ReturnType<typeof pages>, kind: Kind): Promise<void> {
  const group = await read(kind, 1);
  assert.deepEqual([group.total, group.items], [0, []]);
}

async function createStudent(
  tx: TransactionClient,
  { name, status = "ACTIVE" }: { name: string; status?: "ACTIVE" | "INACTIVE" },
): Promise<string> {
  const { id } = await tx.student.create({
    data: { fullName: `${TEST_PREFIX}${name}`, status },
    select: { id: true },
  });
  return id;
}

async function createContract(
  tx: TransactionClient,
  values: { payerId: string; studentId: string; endsOn: string } & Partial<
    Pick<Prisma.ContractUncheckedCreateInput, "commandId" | "deletedAt" | "renewedFromId">
  >,
): Promise<string> {
  const { id } = await tx.contract.create({
    data: {
      commandId: randomUUID(),
      commandFingerprint: "fixture",
      agreedOn: new Date("2090-05-01"),
      startsOn: new Date("2090-05-01"),
      durationMonths: 12,
      monthlyAmountCents: 30_000,
      tuitionCeilingCents: 30_000,
      maximumDiscountPct: 20,
      ...values,
      endsOn: new Date(values.endsOn),
    },
    select: { id: true },
  });
  return id;
}

void it("pages the contracts to renew by end date, counting the whole queue", async () => {
  await rolledBack(async (tx) => {
    const read = pages(tx);
    await emptySchool(tx);
    const payer = await tx.payer.create({ data: { name: `${TEST_PREFIX}Renovação` } });
    const contract = async (
      name: string,
      {
        status,
        ...values
      }: Omit<Parameters<typeof createContract>[1], "payerId" | "studentId"> & {
        status?: "INACTIVE";
      },
    ): Promise<{ id: string; studentId: string; name: string; endsOn: string }> => {
      const studentId = await createStudent(tx, { name, ...(status ? { status } : {}) });
      const id = await createContract(tx, { payerId: payer.id, studentId, ...values });
      return { id, studentId, name: `${TEST_PREFIX}${name}`, endsOn: values.endsOn };
    };
    const last = await contract("Último dia", { endsOn: LAST_DAY });
    const sameDay: Awaited<ReturnType<typeof contract>>[] = [];
    for (let index = 0; index < PAGE; index++)
      sameDay.push(await contract(`Mesmo dia ${index}`, { endsOn: "2091-04-01" }));
    const first = await contract("Hoje", { endsOn: TODAY });

    await contract("Ontem", { endsOn: "2091-03-08" });
    await contract("Depois do prazo", { endsOn: "2091-05-09" });
    await contract("Sem comando", { endsOn: TODAY, commandId: null });
    await contract("Apagado", { endsOn: TODAY, deletedAt: NOW });
    await contract("Inativo", { endsOn: TODAY, status: "INACTIVE" });
    const renewed = await contract("Renovado", { endsOn: TODAY });
    await createContract(tx, {
      payerId: payer.id,
      studentId: renewed.studentId,
      endsOn: "2092-03-09",
      renewedFromId: renewed.id,
    });

    const expected = [
      first,
      ...sameDay.toSorted((left, right) => (left.id < right.id ? -1 : 1)),
      last,
    ].map(({ id, studentId, name, endsOn }) => ({
      id,
      title: name,
      detail: "Conversar sobre a continuidade do contrato",
      date: endsOn,
      action: {
        kind: "link" as const,
        href: `/alunos/${studentId}?secao=financeiro&renovarContrato=${id}&voltar=%2F`,
      },
    }));
    const [one, two, beyond] = [
      await read("renewals", 1),
      await read("renewals", 2),
      await read("renewals", 3),
    ];
    assert.deepEqual([one.total, two.total, beyond.total], [14, 14, 14]);
    assert.deepEqual(structuredClone(one.items), expected.slice(0, PAGE));
    assert.deepEqual(structuredClone(two.items), expected.slice(PAGE));
    assert.deepEqual(beyond.items, []);
  });
});

/** A class in its stage until the given day; the next stage's book is what its students buy. */
async function createMaterialClass(tx: TransactionClient): Promise<{
  enroll: (name: string, status?: "INACTIVE") => Promise<{ id: string; name: string }>;
  endOn: (date: string) => Promise<void>;
}> {
  const tag = randomUUID().slice(0, 8);
  const teacher = await tx.user.create({
    data: {
      email: `fila-${tag}@example.test`,
      name: `${TEST_PREFIX}Docente`,
      role: "TEACHER",
      isEnabled: true,
    },
  });
  const line = await tx.productLine.create({
    data: {
      key: `gre64_dashboard_${tag}`,
      name: `${TEST_PREFIX}${tag}`,
      tracks: {
        create: {
          name: `${TEST_PREFIX}${tag}`,
          stages: {
            create: [1, 2].map((sequence) => ({
              name: `${TEST_PREFIX}Livro ${sequence}`,
              internalCode: `FILA${tag}${sequence}`,
              sequence,
            })),
          },
        },
      },
    },
    select: { tracks: { select: { stages: { orderBy: { sequence: "asc" } } } } },
  });
  const stageId = line.tracks[0]!.stages[0]!.id;
  const period = await tx.period.create({
    data: {
      name: `${TEST_PREFIX}${tag}`,
      startDate: new Date("2091-02-01"),
      endDate: new Date("2091-06-30"),
    },
  });
  const { id: classId } = await tx.class.create({
    data: {
      internalCode: `${TEST_PREFIX}${tag}`,
      portalClassName: `${TEST_PREFIX}${tag}`,
      teacherId: teacher.id,
      scheduleType: "REGULAR",
      format: "IN_PERSON",
      sharedStageId: stageId,
      semesterId: period.id,
      year: 2091,
      capacity: 30,
    },
  });
  const startDate = new Date("2091-02-01");
  return {
    endOn: async (date) => {
      const plannedEndOn = new Date(date);
      await tx.stagePlan.upsert({
        where: { classId },
        create: {
          classId,
          stageId,
          plannedStartOn: startDate,
          plannedEndOn,
          createdById: teacher.id,
        },
        update: { plannedEndOn },
      });
    },
    enroll: async (name, status) => {
      const studentId = await createStudent(tx, { name, ...(status ? { status } : {}) });
      await tx.enrollment.create({
        data: {
          studentId,
          classId,
          entryDate: startDate,
          progressRecords: { create: { stageId, startDate } },
        },
      });
      return { id: studentId, name: `${TEST_PREFIX}${name}` };
    },
  };
}

void it("pages who has a book to buy by name, counting the whole queue", async () => {
  await rolledBack(async (tx) => {
    const read = pages(tx);
    await emptySchool(tx);
    const { enroll, endOn } = await createMaterialClass(tx);
    const last = await enroll("Livro Z");
    const sameName: Awaited<ReturnType<typeof enroll>>[] = [];
    for (let index = 0; index < PAGE; index++) sameName.push(await enroll("Livro M"));
    const first = await enroll("Livro A");
    await enroll("Livro Inativo", "INACTIVE");
    const removed = await enroll("Livro Removido");
    await tx.student.update({ where: { id: removed.id }, data: { deletedAt: NOW } });

    await endOn("2091-05-09");
    await assertEmpty(read, "materials");
    await endOn(LAST_DAY);

    const expected = [
      first,
      ...sameName.toSorted((left, right) => (left.id < right.id ? -1 : 1)),
      last,
    ].map(({ id, name }) => ({
      id,
      title: name,
      detail: `${TEST_PREFIX}Livro 2`,
      date: null,
      action: {
        kind: "link" as const,
        href: `/alunos/${id}?secao=financeiro&material=1&voltar=%2F`,
      },
    }));
    const [one, two, beyond] = [
      await read("materials", 1),
      await read("materials", 2),
      await read("materials", 3),
    ];
    assert.deepEqual([one.total, two.total, beyond.total], [14, 14, 14]);
    assert.deepEqual(structuredClone(one.items), expected.slice(0, PAGE));
    assert.deepEqual(structuredClone(two.items), expected.slice(PAGE));
    assert.deepEqual(beyond.items, []);
  });
});
