import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { after, before, describe, it } from "node:test";
import { createCaller, type StaffUser } from "@lazuli/api";
import { db, type TransactionClient } from "@lazuli/db";
import { SESSIONS_GENERATE_WORKFLOW } from "@lazuli/job-contracts";
import {
  activityListSchema,
  type SaveStudentLedgerInput,
  type StudentLedger,
} from "@lazuli/validators";
import { coverage } from "../../src/assistant/coverage.js";
import { openEnrollmentAtStage } from "../../src/enrollment/data.js";
import { finance } from "../../src/finance/index.js";
import { emptySchool, NOW, type School } from "../support/registration-backfill.js";
import { savedOf } from "../support/registration-checks.js";

const SECOND: [string, string] = ["2026-07-01", "2026-12-31"];
let school: School;
let staff: StaffUser;
let stageId: string;
type Service = ReturnType<typeof createCaller>;
const as = (now = NOW): Service =>
  createCaller({
    db: school.database,
    staffUser: staff,
    now,
    sessionGenerationQueue: {
      enqueueSessionsGenerate: (payload) =>
        Promise.resolve({ workflowName: SESSIONS_GENERATE_WORKFLOW, jobId: "job", payload }),
    },
  });
before(async () => {
  school = await emptySchool();
  const user = await school.database.user.create({
    data: { id: randomUUID(), email: "staff@example.org", name: "Equipe", role: "ADMIN" },
  });
  staff = { id: user.id, role: "ADMIN", name: user.name, email: user.email, isEnabled: true };
  const stage = await school.database.stage.findFirstOrThrow();
  stageId = stage.id;
});
after(async () => {
  await school.close();
  await db.$disconnect();
});

const total = (last: string): string => last.replace(/^\w+: /u, "").replaceAll("to be ", "");
const changes = (lines: string[]): string[] => lines.filter((line) => line.startsWith("would"));

void describe("the script on students who already have registrations", () => {
  void it("leaves alone what staff agreed on other dates, and says so", async () => {
    const student = await school.student();
    const { id } = await school.database.registration.create({
      data: {
        studentId: student,
        startsOn: new Date(SECOND[0]),
        endsOn: new Date(SECOND[1]),
        createdById: staff.id,
      },
    });
    const contract = await school.contract(student, { term: ["2026-08-01", "2026-12-31"] });
    await school.stay(student, { entry: "2026-07-05", half: 2 });
    const before = await savedOf(school, student);
    const { lines, code } = school.script("--write");
    assert.equal(code, 3);
    assert.ok(lines.some((line) => line.startsWith(`review contract ${contract} `)));
    assert.deepEqual(await savedOf(school, student), before);
    assert.equal(before.registrations.find((row) => row.id === id)?.risk, false);
  });

  void it("shows every change first, counts the same, and gives back what was there", async () => {
    const { database } = school;
    const student = await school.student();
    const stay = await school.stay(student, { entry: "2026-07-05", half: 2 });
    const alone = school.script("--write");
    const first = await savedOf(school, student);
    assert.deepEqual(
      first.registrations.map((row) => row.id),
      [stay],
    );
    // A contract from before, that the application did not link.
    const contract = await school.contract(student, { term: SECOND });
    const simulated = school.script();
    assert.equal(changes(simulated.lines).length, 4, simulated.lines.join("\n"));
    const written = school.script("--write");
    assert.equal(total(written.last), total(simulated.last));
    const second = await savedOf(school, student);
    assert.deepEqual(second.contracts, [{ id: contract, registrationId: contract }]);
    // The first cannot be undone under the second, and says it.
    const early = school.script("--undo", alone.run, "--write");
    assert.ok(early.lines.includes(`review student ${student}: CHANGED_AFTERWARDS`));
    assert.deepEqual(await savedOf(school, student), second);
    const preview = school.script("--undo", written.run);
    const undone = school.script("--undo", written.run, "--write");
    assert.equal(total(undone.last), total(preview.last));
    const { contracts, ...back } = await savedOf(school, student);
    assert.deepEqual(back, { registrations: first.registrations, links: first.links });
    assert.deepEqual(contracts, [{ id: contract, registrationId: null }]);
    await database.contract.delete({ where: { id: contract } });
    assert.equal(school.script("--undo", alone.run, "--write").code, 0);
    const none = await savedOf(school, student);
    assert.deepEqual(none.registrations, []);
  });

  void it("shows that the contract takes over the dates of a registration made alone", async () => {
    const { database } = school;
    const student = await school.student();
    const stay = await school.stay(student, { entry: "2026-07-05", half: 2 });
    school.script("--write");
    await database.registration.update({ where: { id: stay }, data: { risk: true } });
    const before = await savedOf(school, student);
    const contract = await school.contract(student, { term: SECOND });
    const simulated = school.script();
    const expected = [
      `would put contract ${contract} in ${stay} (student ${student})`,
      `would clear the dates of registration ${stay}, now in its contract (student ${student})`,
    ];
    assert.deepEqual(changes(simulated.lines), expected);
    const written = school.script("--write");
    assert.equal(total(written.last), total(simulated.last));
    const now = await savedOf(school, student);
    // Nothing else moved: the lines above are all there was to say.
    assert.deepEqual(now, {
      ...before,
      registrations: [{ ...before.registrations[0]!, startsOn: null, endsOn: null }],
      contracts: [{ id: contract, registrationId: stay }],
    });
    school.script("--undo", written.run, "--write");
    const back = await savedOf(school, student);
    assert.deepEqual(back.registrations, before.registrations);
  });

  void it("undoes a run that only linked a class", async () => {
    const student = await school.student();
    await school.contract(student, { term: SECOND });
    school.script("--write");
    const before = await savedOf(school, student);
    await school.stay(student, { entry: "2026-07-05", half: 2 });
    const { run } = school.script("--write");
    const linked = await savedOf(school, student);
    assert.equal(linked.links.length, 1);
    assert.equal(school.script("--undo", run, "--write").code, 0);
    assert.deepEqual(await savedOf(school, student), before);
  });
});

void it("what the script keeps for the undo is seen nowhere", async () => {
  const student = await school.student();
  await school.contract(student, { term: SECOND });
  const { run } = school.script("--write");
  const kept = {
    deduplicationKey: `registrations-backfill:${run}:${student}`,
    deletedAt: { not: null },
  };
  assert.equal(await school.database.activityEvent.count({ where: kept }), 1);
  // The script writes with the real clock.
  const service = as(new Date(Date.now() + 60_000));
  const everything = { period: "ALL", area: "ALL", pageSize: 100 } as const;
  for (const input of [
    everything,
    { ...everything, search: "create-registrations" },
    { ...everything, search: "Matrículas anteriores" },
    { ...everything, financialStudentId: student },
  ]) {
    const { rows, total } = await service.activity.list(activityListSchema.parse(input));
    assert.deepEqual([rows, total], [[], 0]);
  }
  assert.deepEqual(await service.activity.actors(), []);
  assert.ok("excluded" in coverage["ActivityEvent"]!);
});

/** Skips the folders of others before going into them: reading all of node_modules took 25 s. */
function sourcesIn(folder: string): string[] {
  const entries = readdirSync(new URL(`../../../../${folder}/`, import.meta.url), {
    withFileTypes: true,
  });
  return entries.flatMap((entry) => {
    const name = `${folder}/${entry.name}`;
    if (entry.isDirectory())
      return /^(node_modules|generated|test|\.next|dist)$/u.test(entry.name) ? [] : sourcesIn(name);
    return /\.(ts|tsx|mjs|js|sql|sh)$/u.test(name) ? [name] : [];
  });
}

void it("nothing in the system erases the history that keeps the undo", () => {
  const erases = /activityEvent\s*\.\s*delete|(DELETE FROM|TRUNCATE)[^;]*"ActivityEvent"/iu;
  const files = ["apps", "packages", "infra", "scripts"].flatMap((folder) => sourcesIn(folder));
  assert.ok(files.length > 500);
  const erasing = files.filter((name) =>
    erases.test(readFileSync(new URL(`../../../../${name}`, import.meta.url), "utf8")),
  );
  assert.deepEqual(erasing, ["infra/deploy/registrations-backfill.mjs"]);
});

void it("a receipt being typed is still good after the registration is created", async () => {
  const student = await school.student();
  const contract = await school.contract(student, { term: SECOND, due: "2026-09-10" });
  const charge = await school.database.installment.findFirstOrThrow({
    where: { order: { contractId: contract } },
  });
  const version = async (): Promise<string> => {
    const [preview] = await finance(school.database, staff.id).previewPayments(
      { date: "2026-08-15", items: [{ installmentId: charge.id }] },
      NOW,
    );
    return preview!.line!.version;
  };
  const before = await version();
  school.script("--write");
  assert.equal(await version(), before);
});

const mark = (
  ledger: StudentLedger,
  { risk, ...rest }: { risk: boolean } & Pick<Partial<SaveStudentLedgerInput>, "risks">,
): Promise<StudentLedger> =>
  as().finance.saveStudentLedger({
    studentId: ledger.studentId,
    commandId: randomUUID(),
    version: ledger.version,
    text: risk ? "Risco de saída marcado" : "Risco de saída retirado",
    enrollments: { put: [{ ...ledger.enrollments[0]!, risk }], remove: [] },
    charges: { put: [], remove: [] },
    ...rest,
  });

void describe("the risk on the student's page", () => {
  for (const scripted of [true, false])
    void it(`is saved with its reason, undone and redone, ${scripted ? "after" : "before"} the script`, async () => {
      const student = await school.student();
      const contract = await school.contract(student, { term: SECOND });
      if (scripted) school.script("--write");
      const ledger = await school.page(student);
      await assert.rejects(mark(ledger, { risk: true }), /Informe o motivo/u);
      const risks = [
        { enrollmentId: contract, reason: "FINANCIAL" as const, narrative: "Falou em parar." },
      ];
      const marked = await mark(ledger, { risk: true, risks });
      assert.equal(marked.enrollments[0]!.risk, true);
      const change = marked.changes.at(-1)!;
      assert.equal(change.text, "Risco de saída marcado · Financeiro: Falou em parar.");
      const revert = ({ version }: StudentLedger): Promise<StudentLedger> =>
        as().finance.revertStudentLedger({
          studentId: student,
          commandId: randomUUID(),
          version,
          changeId: change.id,
          reach: "ONLY",
        });
      const undone = await revert(marked);
      assert.equal(undone.enrollments[0]!.risk, false);
      const redone = await revert(undone);
      assert.equal(redone.enrollments[0]!.risk, true);
      const closed = await mark(redone, { risk: false });
      assert.equal(closed.enrollments[0]!.risk, false);
      const kept = await savedOf(school, student);
      assert.equal(kept.registrations[0]!.risk, false);
    });
});

void it("undoing a risk that the formation already closed says that nothing is left to undo", async () => {
  const student = await school.student();
  const contract = await school.contract(student, { term: SECOND });
  const risks = [{ enrollmentId: contract, reason: "DISINTEREST" as const }];
  const marked = await mark(await school.page(student), { risk: true, risks });
  const { id: changeId } = marked.changes.at(-1)!;
  // What closing it in the class formation leaves here.
  await school.database.registration.updateMany({
    where: { studentId: student },
    data: { risk: false },
  });
  const revert = async (): Promise<StudentLedger> => {
    const { version } = await school.page(student);
    return as().finance.revertStudentLedger({
      studentId: student,
      commandId: randomUUID(),
      version,
      changeId,
      reach: "ONLY",
    });
  };
  await assert.rejects(revert(), {
    message: "O sinal de risco já foi tirado na Formação de turmas. Não há o que desfazer.",
  });
  // Something else of the enrollment changed too: the risk is still open, so it is not said closed.
  await school.database.registration.updateMany({
    where: { studentId: student },
    data: { risk: true, endedOn: new Date("2026-09-01") },
  });
  await assert.rejects(revert(), /^TRPCError: Esta matrícula mudou depois/u);
});

const pause = (): { given: Promise<void>; give: () => void } => {
  let give!: () => void;
  const given = new Promise<void>((done) => {
    give = done;
  });
  return { given, give: () => give() };
};

const shorten = async (name: string, through: string): Promise<void> => {
  const period = await school.database.period.findFirstOrThrow({ where: { name } });
  const change = {
    action: "period" as const,
    id: period.id,
    name,
    from: "2026-07-01",
    through,
    expectedUpdatedAt: period.updatedAt.toISOString(),
  };
  const { changes: academic } = as().calendar.academic;
  const preview = await academic.preview(change);
  await academic.confirm({
    change,
    fingerprint: preview.fingerprint,
    commandId: randomUUID(),
    confirmationText: preview.confirmationPhrase ?? undefined,
  });
};

void describe("an entry while the dates of the semester change", () => {
  for (const agreed of [true, false])
    void it(`ends with the new dates, ${agreed ? "under a renewal" : "without a contract"}`, async () => {
      const student = await school.student();
      const renewal = agreed
        ? await school
            .contract(student, { term: ["2026-01-01", "2026-12-20"] })
            .then((renewedFromId) =>
              school.contract(student, { term: ["2026-12-21", "2027-12-20"], renewedFromId }),
            )
        : null;
      const classId = await school.room(2026, 2);
      const room = await school.database.class.findUniqueOrThrow({
        where: { id: classId },
        include: { semester: true },
      });
      const entered = pause();
      const go = pause();
      const enter = (tx: TransactionClient): Promise<object> =>
        openEnrollmentAtStage({
          database: tx,
          studentId: student,
          classId,
          entryDate: new Date("2026-08-15"),
          stageId,
          capacityOverrideReason: undefined,
          contractPending: true,
        });
      const entry = school.database.$transaction(
        async (tx) => {
          await enter(tx);
          entered.give();
          await go.given;
        },
        { timeout: 20_000 },
      );
      await entered.given;
      const changing = shorten(room.semester.name, "2026-12-20");
      await new Promise((done) => {
        setTimeout(done, 700);
      });
      go.give();
      await Promise.all([entry, changing]);
      const { registrations, links } = await savedOf(school, student);
      assert.equal(links.length, 1);
      assert.ok(!links.some(({ registrationId }) => registrationId === renewal));
      const ends = registrations.map((row) => row.endsOn);
      if (!agreed) assert.deepEqual(ends, [new Date("2026-12-20")]);
      await shorten(room.semester.name, "2026-12-31");
      const longer = await savedOf(school, student);
      assert.equal(longer.links.length, agreed ? 2 : 1);
      // One at a time and in any order: neither waits for the other for ever.
      const other = await school.student();
      await Promise.all([
        shorten(room.semester.name, "2026-12-20"),
        school.database.$transaction((tx) =>
          openEnrollmentAtStage({
            database: tx,
            studentId: other,
            classId,
            entryDate: new Date("2026-08-15"),
            stageId,
            capacityOverrideReason: undefined,
            contractPending: true,
          }),
        ),
      ]);
      const last = await savedOf(school, other);
      assert.deepEqual(
        last.registrations.map((row) => row.endsOn),
        [new Date("2026-12-20")],
      );
      await shorten(room.semester.name, "2026-12-31");
    });
});
