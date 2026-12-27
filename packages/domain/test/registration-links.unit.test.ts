import assert from "node:assert/strict";
import { it } from "node:test";
import { linkClasses } from "../src/registration-links.js";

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
