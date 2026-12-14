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

void it("warns only for teachers that access needs a teaching profile", () => {
  assert.equal(accessNeedsTeaching("TEACHER"), true);
  assert.equal(accessNeedsTeaching("COORDINATOR"), false);
  assert.equal(accessNeedsTeaching("SECRETARY"), false);
  assert.equal(accessNeedsTeaching("ADMIN"), false);
});
