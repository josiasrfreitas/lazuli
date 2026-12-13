import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  CAPABILITIES,
  hasCapabilities,
  hasCapability,
  isAdministrativeRole,
  type Capability,
} from "../src/capabilities.js";
import { evaluateStaffAccess, type StaffRole } from "../src/staff-access.js";

const ROLES: readonly StaffRole[] = [
  "SYSTEM_ADMIN",
  "ADMIN",
  "COORDINATOR",
  "SECRETARY",
  "TEACHER",
];

/** The owner's decision of 13/12/2026, written out by hand: who holds each data class. */
const DECIDED_HOLDERS: Record<Capability, readonly StaffRole[]> = {
  expenses: ["SYSTEM_ADMIN", "ADMIN"],
  "revenue-totals": ["SYSTEM_ADMIN", "ADMIN"],
  "contracts-receivables": ["SYSTEM_ADMIN", "ADMIN", "COORDINATOR"],
  "staff-records": ["SYSTEM_ADMIN", "ADMIN"],
  "teacher-performance": ["SYSTEM_ADMIN", "ADMIN"],
};

void describe("profile capabilities", () => {
  void it("grants each data class exactly to the profiles the owner decided", () => {
    const holders = Object.fromEntries(
      CAPABILITIES.map((capability) => [
        capability,
        ROLES.filter((role) => hasCapability(role, capability)),
      ]),
    );

    assert.deepEqual(holders, DECIDED_HOLDERS);
  });

  void it("requires every capability of a list, and nothing for an empty list", () => {
    assert.equal(hasCapabilities("COORDINATOR", ["contracts-receivables"]), true);
    assert.equal(
      hasCapabilities("COORDINATOR", ["contracts-receivables", "revenue-totals"]),
      false,
    );
    assert.equal(hasCapabilities("SECRETARY", []), true);
  });

  void it("holds nothing for a role outside the enum", () => {
    assert.equal(hasCapability("INTERN" as StaffRole, "expenses"), false);
    assert.equal(isAdministrativeRole("INTERN" as StaffRole), false);
  });

  void it("treats the four office profiles as administrative, and no other", () => {
    assert.deepEqual(
      ROLES.filter((role) => isAdministrativeRole(role)),
      ["SYSTEM_ADMIN", "ADMIN", "COORDINATOR", "SECRETARY"],
    );
  });
});

void describe("sign-in opens to the restricted administrative profiles", () => {
  void it("enables every profile, including COORDINATOR and SECRETARY", () => {
    const enabled = ROLES.filter(
      (role) => evaluateStaffAccess({ email: "probe@example.com", role, isEnabled: true }).allowed,
    );

    assert.deepEqual(enabled, ["SYSTEM_ADMIN", "ADMIN", "COORDINATOR", "SECRETARY", "TEACHER"]);
  });
});
