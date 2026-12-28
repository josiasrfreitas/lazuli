import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { db } from "@lazuli/db";
import type { StudentLedger } from "@lazuli/validators";
import { emptySchool, type School } from "../support/registration-backfill.js";
import { REGISTRATION_CASES, type RegistrationCase } from "../support/registration-cases.js";
import { savedOf } from "../support/registration-checks.js";

let school: School;
before(async () => {
  school = await emptySchool();
});
after(async () => {
  await school.close();
  await db.$disconnect();
});

type Ids = { student: string; contracts: Map<string, string>; classes: Map<string, string> };
async function build(row: RegistrationCase): Promise<Ids> {
  const student = await school.student();
  const contracts = new Map<string, string>();
  for (const [name, { renews, ...input }] of Object.entries(row.contracts)) {
    const renewedFromId = renews && contracts.get(renews);
    const id = await school.contract(student, {
      ...input,
      ...(renewedFromId && { renewedFromId }),
    });
    contracts.set(name, id);
  }
  const classes = new Map<string, string>();
  for (const [name, stay] of Object.entries(row.classes))
    classes.set(name, await school.stay(student, stay));
  return { student, contracts, classes };
}

/** In the words of the table, with the names it gives to contracts and classes. */
type Answer = Pick<RegistrationCase, "expected"> & { review: string[] };
const nameOf = (names: Map<string, string>, id: string): string =>
  [...names].find(([, value]) => value === id)?.[0] ?? id;

function onPage({ enrollments, pending }: StudentLedger, ids: Ids): Answer {
  const expected = [...ids.classes].map(([name, stay]) => {
    const around = enrollments.filter(({ classes }) => classes.some(({ id }) => id === stay));
    const isPending = pending.some(({ kind, id }) => kind === "class" && id === stay);
    if (isPending) return [name, around.length === 0 ? "review" : "guessed"];
    const agreed = around.flatMap(({ contractId }) =>
      contractId ? [nameOf(ids.contracts, contractId)] : [],
    );
    return [name, agreed.length === 0 && around.length === 1 ? "own" : agreed];
  });
  const review = pending.filter(({ kind }) => kind === "contract");
  return {
    expected: Object.fromEntries(expected) as Answer["expected"],
    review: review.map(({ id }) => nameOf(ids.contracts, id)),
  };
}

async function onRecord(ids: Ids, lines: string[]): Promise<Answer> {
  const { links, contracts } = await savedOf(school, ids.student);
  const contractOf = new Map(contracts.map((row) => [row.registrationId, row.id]));
  const expected = [...ids.classes].map(([name, stay]) => {
    const around = links.filter(({ enrollmentId }) => enrollmentId === stay);
    if (around.length === 0)
      return [name, lines.some((line) => line.startsWith(`review class ${stay} `)) ? "review" : []];
    const agreed = around.flatMap(({ registrationId }) => {
      const id = contractOf.get(registrationId);
      return id ? [nameOf(ids.contracts, id)] : [];
    });
    const order = [...ids.contracts.keys()];
    agreed.sort((left, right) => order.indexOf(left) - order.indexOf(right));
    return [name, agreed.length === 0 ? "own" : agreed];
  });
  const review = [...ids.contracts].filter(([, id]) =>
    lines.some((line) => line.startsWith(`review contract ${id} `)),
  );
  return {
    expected: Object.fromEntries(expected) as Answer["expected"],
    review: review.map(([name]) => name),
  };
}

void describe("what a secretary expects of a student who", () => {
  for (const row of REGISTRATION_CASES)
    void it(row.name, async () => {
      const ids = await build(row);
      const wanted: Answer = { expected: row.expected, review: row.review ?? [] };
      const page = await school.page(ids.student);
      assert.deepEqual(onPage(page, ids), wanted, "the page, before the script");
      const { lines } = school.script("--write");
      assert.deepEqual(await onRecord(ids, lines), wanted, "the script");
      assert.deepEqual(await school.page(ids.student), page, "the page, after the script");
    });
});
