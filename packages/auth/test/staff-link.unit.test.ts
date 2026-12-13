import assert from "node:assert/strict";
import { test } from "node:test";
import { setErrorReporter } from "@lazuli/logging";
import { sendStaffLink } from "../src/staff-link.js";

void test("reports unsupported staff roles while keeping link requests generic", async (context) => {
  const events: { message: string; tags: Record<string, string> }[] = [];
  setErrorReporter((error, tags) => events.push({ message: error.message, tags }));
  context.after(() => setErrorReporter(undefined));
  const deliver = context.mock.fn(() => Promise.resolve());
  // Every known role signs in; a role the code does not know is the one left unsupported.
  const staff = { role: "FINANCE" as never, email: "staff@example.test", isEnabled: true };
  for (const operation of ["magic-link", "password-reset"] as const) {
    await sendStaffLink(staff, { operation, deliver });
    assert.deepEqual(events.at(-1), {
      message: "ROLE_NOT_ENABLED",
      tags: { service: "web", role: "FINANCE", operation },
    });
    await sendStaffLink(null, { operation, deliver });
    await sendStaffLink({ ...staff, isEnabled: false }, { operation, deliver });
  }
  assert.equal(events.length, 2);
  assert.equal(deliver.mock.callCount(), 0);
  await sendStaffLink({ ...staff, role: "ADMIN" }, { operation: "magic-link", deliver });
  await sendStaffLink({ ...staff, role: "SECRETARY" }, { operation: "magic-link", deliver });
  assert.equal(deliver.mock.callCount(), 2);
});
