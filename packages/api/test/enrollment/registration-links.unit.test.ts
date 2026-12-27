import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";

const PACKAGES = fileURLToPath(new URL("../../..", import.meta.url));
const SOURCES = ["api/src", "db/src", "worker-handlers/src"];
/** Writes to a contract or a class entry that change no date, class or student. */
const UNRELATED = new Set([
  "api/src/finance/internal/signature.ts",
  "api/src/finance/internal/termination-reversal.ts",
  "db/src/seed-dev.ts",
]);
/** Written in the middle of a save that settles everything once, at its end. */
const SETTLED_BY = new Map([
  [
    "api/src/finance/internal/student-ledger-registration.ts",
    "api/src/finance/internal/student-ledger-write.ts",
  ],
]);
const WRITES =
  /\.(?:enrollment|contract)\.(?:create|update|upsert|delete)\w*\(|(?:UPDATE|INSERT INTO|DELETE FROM) "(?:Enrollment|Contract)"/u;

void it("whoever writes a contract or a class entry settles the registrations", () => {
  const files = SOURCES.flatMap((source) =>
    readdirSync(path.join(PACKAGES, source), { recursive: true, encoding: "utf8" })
      .filter((name) => name.endsWith(".ts") && !name.includes("generated"))
      .map((name) => path.join(source, name)),
  );
  const writers = files.filter(
    (file) => !UNRELATED.has(file) && WRITES.test(readFileSync(path.join(PACKAGES, file), "utf8")),
  );
  assert.ok(writers.length > 10);
  assert.deepEqual(
    writers.filter((file) => {
      const source = readFileSync(path.join(PACKAGES, SETTLED_BY.get(file) ?? file), "utf8");
      return !/await (?:settle|sync)Registrations\(|lockStudents\(query/u.test(source);
    }),
    [],
  );
});
