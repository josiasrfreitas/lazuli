import assert from "node:assert/strict";
import { it } from "node:test";
import {
  linkClasses,
  planRegistrations,
  type RegistrationFacts,
} from "../src/registration-links.js";

const first = { id: "a", start: "2026-01-01", end: "2026-06-30" };
const second = { id: "b", start: "2026-07-01", end: "2026-12-31" };
const link = (contracts: (typeof first)[], from: string, to: string) =>
  linkClasses({ contracts, stays: [{ id: "stay", from, to }] })[0]!;

void it("links a class to the contract around it, or to both sides of a renewal", () => {
  assert.deepEqual(link([second, first], "2026-02-01", "2026-06-30").contractIds, ["a"]);
  assert.deepEqual(link([second, first], "2026-02-01", "2026-12-15").contractIds, ["a", "b"]);
});
void it("leaves the class without a link instead of guessing", () => {
  assert.equal(link([first], "2025-02-01", "2025-12-15").reason, "NO_CONTRACT");
  const same = { ...second, start: "2026-06-30" };
  assert.deepEqual(link([first, same], "2026-02-01", "2026-12-15"), {
    stayId: "stay",
    contractIds: [],
    reason: "SIMULTANEOUS_CONTRACTS",
  });
});

const nothing: RegistrationFacts = {
  contracts: [],
  stays: [],
  registrations: [],
  links: [],
  taken: [],
};
const contract = { registrationId: null, lost: false, renewedFromId: null };
const saved = {
  id: "stay",
  startsOn: "2026-02-01",
  endsOn: "2026-06-30",
  endedOn: null,
  renewedFromId: null,
  automatic: true,
  withContract: false,
  inUse: false,
  edited: false,
};
const stay = { id: "stay", from: "2026-02-01", to: "2026-06-30", exit: null };
const own = {
  registrationId: "stay",
  enrollmentId: "stay",
  reason: "CLASS_WITHOUT_CONTRACT",
};
void it("replaces the registration of a class by the one of its contract, unless it is in use", () => {
  const facts = {
    ...nothing,
    contracts: [{ ...contract, ...first }],
    stays: [stay],
    registrations: [saved],
    links: [own],
  };
  const replaced = planRegistrations(facts);
  assert.deepEqual(replaced.drop, ["stay"]);
  assert.deepEqual(
    replaced.create.map((row) => row.id),
    ["a"],
  );
  const kept = planRegistrations({ ...facts, registrations: [{ ...saved, inUse: true }] });
  assert.deepEqual(kept.attach, [{ contractId: "a", registrationId: "stay" }]);
  assert.deepEqual([kept.create, kept.drop, kept.link, kept.unlink], [[], [], [], []]);
});
void it("changes nothing when everything is already in place, nor in what staff linked", () => {
  const plan = planRegistrations({
    ...nothing,
    stays: [stay, { ...stay, id: "chosen" }],
    registrations: [
      saved,
      { ...saved, id: "hand", automatic: false, startsOn: "2025-01-01", endsOn: "2025-12-31" },
    ],
    links: [own, { registrationId: "hand", enrollmentId: "chosen", reason: null }],
  });
  assert.deepEqual(Object.values(plan).flat(), []);
});
