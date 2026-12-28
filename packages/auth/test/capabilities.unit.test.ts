import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  CAPABILITIES,
  CLIENT_SCOPES,
  hasCapabilities,
  hasCapabilitiesThrough,
  hasCapability,
  isAdministrativeRole,
  type ApiClient,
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

/** The owner's decisions through 17/12/2026, written out by hand: who holds each data class. */
const DECIDED_HOLDERS: Record<Capability, readonly StaffRole[]> = {
  expenses: ["SYSTEM_ADMIN", "ADMIN"],
  "revenue-totals": ["SYSTEM_ADMIN", "ADMIN"],
  "contracts-receivables": ["SYSTEM_ADMIN", "ADMIN", "COORDINATOR"],
  "staff-records": ["SYSTEM_ADMIN", "ADMIN"],
  "teacher-performance": ["SYSTEM_ADMIN", "ADMIN"],
  "personal-notes": ["SYSTEM_ADMIN", "ADMIN"],
  "student-removal": ["SYSTEM_ADMIN", "ADMIN"],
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

void describe("client scopes: the person grants, the client restricts", () => {
  void it("lets the web application carry every capability the person holds", () => {
    const holders = Object.fromEntries(
      CAPABILITIES.map((capability) => [
        capability,
        ROLES.filter((role) =>
          hasCapabilitiesThrough(role, { client: "app", capabilities: [capability] }),
        ),
      ]),
    );

    assert.deepEqual(holders, DECIDED_HOLDERS);
  });

  void it("limits chat and cli to explicitly listed capabilities as the registry grows", () => {
    const allowed = [
      "expenses",
      "revenue-totals",
      "contracts-receivables",
      "teacher-performance",
    ] as const satisfies readonly Capability[];

    // A filtered registry has variable length and cannot satisfy this literal tuple.
    const chat: typeof allowed = CLIENT_SCOPES.chat;
    const cli: typeof allowed = CLIENT_SCOPES.cli;
    assert.deepEqual(chat, allowed);
    assert.deepEqual(cli, allowed);
    const granted = (client: ApiClient): Capability[] =>
      CAPABILITIES.filter((capability) =>
        hasCapabilitiesThrough("SYSTEM_ADMIN", { client, capabilities: [capability] }),
      );
    assert.deepEqual(granted("chat"), allowed);
    assert.deepEqual(granted("cli"), allowed);
  });

  void it("never lets the chat or the command line carry staff records, even for SYSTEM_ADMIN", () => {
    for (const client of ["chat", "cli"] as const)
      assert.equal(
        hasCapabilitiesThrough("SYSTEM_ADMIN", { client, capabilities: ["staff-records"] }),
        false,
        client,
      );
    assert.equal(
      hasCapabilitiesThrough("ADMIN", { client: "chat", capabilities: ["revenue-totals"] }),
      true,
    );
  });

  void it("never widens what the person holds", () => {
    assert.equal(
      hasCapabilitiesThrough("COORDINATOR", { client: "chat", capabilities: ["revenue-totals"] }),
      false,
    );
    assert.equal(
      hasCapabilitiesThrough("ADMIN", { client: "bot" as ApiClient, capabilities: ["expenses"] }),
      false,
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
