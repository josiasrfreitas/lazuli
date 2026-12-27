import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import {
  createDbClient,
  db,
  getDatabaseUrl,
  seedCourseCatalog,
  type DatabaseClient,
} from "@lazuli/db";
import type { StudentLedger } from "@lazuli/validators";
import { finance } from "../../src/finance/index.js";

export const NOW = new Date("2026-08-15T15:00:00Z");
const SCRIPT = fileURLToPath(
  new URL("../../../../infra/deploy/create-registrations.mjs", import.meta.url),
);
type Answer = { code: number | null; lines: string[]; run: string; last: string };
type Term = [string, string];
type Builders = {
  /** A personalized class of that half of the year. */
  room: (year: number, half: 1 | 2) => Promise<string>;
  student: () => Promise<string>;
  /** A contract with one tuition charge; without a term, only the charge says when it was. */
  contract: (
    studentId: string,
    input: {
      term?: Term;
      due?: string;
      endedOn?: string;
      renewedFromId?: string;
      createdAt?: Date;
    },
  ) => Promise<string>;
  stay: (
    studentId: string,
    input: { entry: string; exit?: string; half: 1 | 2 },
  ) => Promise<string>;
};
export type School = Builders & {
  database: DatabaseClient;
  script: (...options: string[]) => Answer;
  page: (studentId: string) => Promise<StudentLedger>;
  close: () => Promise<void>;
};

/** A migrated database of its own, since the script goes through every student it finds. */
export async function emptySchool(): Promise<School> {
  const name = `lazuli_registrations_${randomUUID().replaceAll("-", "")}`;
  await db.$executeRawUnsafe(`CREATE DATABASE "${name}"`);
  const address = new URL(getDatabaseUrl());
  address.pathname = `/${name}`;
  const run = (...command: string[]): SpawnSyncReturns<string> =>
    spawnSync("env", [`DATABASE_URL=${address.href}`, ...command], { encoding: "utf8" });
  const migrated = run("pnpm", "--filter", "@lazuli/db", "prisma:deploy");
  if (migrated.status !== 0) throw new Error(migrated.stderr);
  const database = createDbClient(address.href);
  await seedCourseCatalog(database);
  const script: School["script"] = (...options) => {
    const { status, stdout } = run("node", "--no-warnings", SCRIPT, ...options);
    const lines = stdout.trim().split("\n");
    return { code: status, lines, run: lines[0]!.replace(/^run /u, ""), last: lines.at(-1)! };
  };
  return {
    database,
    script,
    page: (studentId) => finance(database, randomUUID()).studentLedger({ studentId, now: NOW }),
    close: async (): Promise<void> => {
      await database.$disconnect();
      await db.$executeRawUnsafe(`DROP DATABASE "${name}" WITH (FORCE)`);
    },
    ...builders(database),
  };
}

const day = (text: string): Date => new Date(`${text}T00:00:00Z`);

function builders(database: DatabaseClient): Builders {
  const classIn = async (year: number, half: 1 | 2): Promise<string> => {
    const [startDate, endDate] =
      half === 1
        ? [day(`${year}-01-01`), day(`${year}-06-30`)]
        : [day(`${year}-07-01`), day(`${year}-12-31`)];
    const code = randomUUID();
    const period =
      (await database.period.findFirst({ where: { startDate } })) ??
      (await database.period.create({ data: { name: code, startDate, endDate } }));
    const teacher = await database.user.create({
      data: { id: code, email: `${code}@example.org`, name: "Docente", role: "TEACHER" },
    });
    const row = await database.class.create({
      data: {
        internalCode: code,
        teacherId: teacher.id,
        scheduleType: "PERSONALIZED",
        format: "IN_PERSON",
        semesterId: period.id,
        year,
        capacity: 8,
        portalClassName: code,
      },
    });
    return row.id;
  };
  return {
    room: classIn,
    student: async () => {
      const { id } = await database.student.create({
        data: { fullName: "NOME SINTETICO", status: "ACTIVE" },
      });
      return id;
    },
    contract: async (studentId, input) => {
      const { term, due, endedOn, renewedFromId, createdAt } = input;
      const { id } = await database.contract.create({
        data: {
          student: { connect: { id: studentId } },
          payer: { create: { name: "PAGADOR SINTETICO" } },
          monthlyAmountCents: 30_000,
          ...(term && { startsOn: day(term[0]), endsOn: day(term[1]) }),
          ...(endedOn && {
            terminatedAt: new Date(`${endedOn}T15:00:00Z`),
            terminationCommandId: randomUUID(),
            terminationFingerprint: "fixture",
            terminationSnapshot: {},
          }),
          ...(renewedFromId && { renewedFrom: { connect: { id: renewedFromId } } }),
          ...(createdAt && { createdAt }),
          ...(due && {
            orders: {
              create: {
                kind: "TUITION",
                principalAmountCents: 30_000,
                startDate: day(due),
                dueDay: 10,
                installments: {
                  create: { sequenceNumber: 1, dueDate: day(due), amountCents: 30_000 },
                },
              },
            },
          }),
        },
      });
      return id;
    },
    stay: async (studentId, input) => {
      const { entry, exit, half } = input;
      // One open class in each course: a second one at once is of another course.
      const usual = await database.stage.findFirstOrThrow();
      const other = await database.stage.findFirstOrThrow({
        where: {
          track: {
            status: "ACTIVE",
            stages: {
              none: { progressRecords: { some: { endDate: null, enrollment: { studentId } } } },
            },
          },
        },
        orderBy: { id: "asc" },
      });
      const busy = await database.enrollment.count({ where: { studentId, exitDate: null } });
      const stage = busy > 0 ? other : usual;
      const { id } = await database.enrollment.create({
        data: {
          student: { connect: { id: studentId } },
          class: { connect: { id: await classIn(Number(entry.slice(0, 4)), half) } },
          entryDate: day(entry),
          ...(exit
            ? { exitDate: day(exit), exitReason: "DROPPED" }
            : { progressRecords: { create: { stageId: stage.id, startDate: day(entry) } } }),
        },
      });
      return id;
    },
  };
}
