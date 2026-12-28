import assert from "node:assert/strict";
import { it } from "node:test";
import { planRegistrations, type RegistrationFacts } from "../src/registration-links.js";

const first = { id: "a", startsOn: "2026-01-01", endsOn: "2026-06-30", endedOn: null };
const nothing: RegistrationFacts = {
  contracts: [],
  stays: [],
  registrations: [],
  links: [],
  taken: [],
  today: "2026-03-01",
  placements: [],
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
  risk: false,
  inUse: false,
  edited: false,
};
const stay = { id: "stay", from: "2026-02-01", periodEnd: "2026-06-30", exit: null };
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
  assert.deepEqual(kept.attach, [{ contractId: "a", registrationId: "stay", byHand: false }]);
  assert.deepEqual([kept.create, kept.drop, kept.link, kept.unlink], [[], [], [], []]);
});
void it("does not give the contract that ends that day to the registration of the next class", () => {
  const next = { ...saved, startsOn: "2026-06-30", endsOn: "2026-12-31", inUse: true };
  const facts = {
    ...nothing,
    contracts: [{ ...contract, ...first }],
    stays: [{ ...stay, from: "2026-06-30", periodEnd: "2026-12-31" }],
    registrations: [next],
    links: [own],
  };
  const plan = planRegistrations(facts);
  assert.deepEqual([plan.attach, plan.link, plan.pending], [[], [], []]);
  const renewal = { ...first, id: "b", startsOn: "2026-06-30", endsOn: "2026-12-30" };
  const renewed = planRegistrations({
    ...facts,
    contracts: [...facts.contracts, { ...contract, ...renewal }],
  });
  assert.deepEqual(renewed.attach, [{ contractId: "b", registrationId: "stay", byHand: false }]);
  assert.deepEqual(renewed.pending, []);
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
void it("hands the risk of a proposal over, and gives it back while nothing is certain", () => {
  const facts = {
    ...nothing,
    stays: [stay],
    registrations: [{ ...saved, risk: true }],
    links: [own],
    placements: [{ id: "place", enrollmentId: "stay", risk: false }],
  };
  assert.deepEqual(planRegistrations({ ...facts, contracts: [{ ...contract, ...first }] }).raise, [
    "a",
  ]);
  const between = planRegistrations({
    ...facts,
    contracts: [
      { ...contract, ...first },
      { ...contract, ...first, id: "b" },
    ],
  });
  assert.deepEqual(between.raise, []);
  assert.deepEqual(between.flags, [{ placementId: "place", active: true }]);
});
