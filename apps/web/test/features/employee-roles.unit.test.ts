import assert from "node:assert/strict";
import { it } from "node:test";

import {
  ASSIGNABLE_ROLES,
  ROLE_LABELS,
  accessNeedsTeaching,
} from "../../src/features/teachers/employee-labels.js";

void it("offers the restricted administrative profiles with their own labels, never SYSTEM_ADMIN", () => {
  assert.deepEqual(
    ASSIGNABLE_ROLES.map((role) => ROLE_LABELS[role]),
    ["Administração", "Coordenação", "Docente", "Secretaria"],
  );
});

void it("warns that a role reaches the system only through teaching until sign-in enables it", () => {
  assert.equal(accessNeedsTeaching("TEACHER"), true);
  assert.equal(accessNeedsTeaching("COORDINATOR"), true);
  assert.equal(accessNeedsTeaching("SECRETARY"), true);
  assert.equal(accessNeedsTeaching("ADMIN"), false);
});
