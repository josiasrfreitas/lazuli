import assert from "node:assert/strict";
import { it } from "node:test";
import { afterLast, crossedBy, freeAfter } from "../src/registration-dates.js";

type Row = { start: string; end: string; endedOn: string | null };
const row = (start: string, end: string): Row => ({ start, end, endedOn: null });
const LAST = row("2027-01-16", "2027-06-19");
const FIRST = row("2026-08-01", "2026-12-18");

void it("one enrollment at a time: a single day in common crosses, the day beside does not", () => {
  const cases: [string, string, string, Row | undefined][] = [
    ["the day after", "2027-06-20", "2027-12-19", undefined],
    ["the last day", "2027-06-19", "2027-12-19", LAST],
    ["the first day", "2026-12-19", "2027-01-16", LAST],
    ["between the two", "2026-12-19", "2027-01-15", undefined],
    ["both", "2026-12-01", "2027-02-01", LAST],
    ["the past, whole", "2026-02-01", "2026-07-31", undefined],
    ["the past, by one day", "2026-02-01", "2026-08-01", FIRST],
  ];
  for (const [name, start, end, crossed] of cases)
    assert.equal(crossedBy({ before: null, after: { start, end } }, [FIRST, LAST]), crossed, name);
});

const from = (start: string): Parameters<typeof crossedBy>[0] => ({
  before: null,
  after: { start, end: "2027-12-19" },
});
void it("the day it was ended is already free, and one ended before it began takes no day", () => {
  const ended = { ...LAST, endedOn: "2027-02-10" };
  assert.equal(crossedBy(from("2027-02-10"), [ended]), undefined);
  assert.equal(crossedBy(from("2027-02-09"), [ended]), ended);
  assert.equal(afterLast([FIRST, ended]), "2027-02-10");
  const never = { ...LAST, endedOn: "2026-12-30" };
  assert.equal(crossedBy(from("2026-12-19"), [never]), undefined);
});

void it("one that already crosses is corrected freely, and goes no further into the other", () => {
  const before = { start: "2026-12-19", end: "2027-01-31" };
  const reached = (change: Partial<typeof before>): Row | undefined =>
    crossedBy({ before, after: { ...before, ...change } }, [FIRST, LAST]);
  assert.equal(reached({}), undefined);
  assert.equal(reached({ end: "2027-01-20" }), undefined);
  assert.equal(reached({ end: "2027-02-01" }), LAST);
  assert.equal(reached({ start: "2026-12-18" }), FIRST);
});

void it("the next one begins after the last, on a day nobody holds", () => {
  assert.equal(afterLast([]), null);
  assert.equal(afterLast([LAST, FIRST]), "2027-06-20");
  assert.equal(freeAfter(FIRST, [FIRST, LAST]), "2026-12-19");
  const beside = row("2026-12-19", "2027-01-15");
  assert.equal(freeAfter(FIRST, [FIRST, beside, LAST]), "2027-06-20");
});
