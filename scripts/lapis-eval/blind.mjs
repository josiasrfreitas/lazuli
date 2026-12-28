import assert from "node:assert/strict";
import { randomInt, randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const files = process.argv.slice(2);
assert.equal(files.length, 2);
const [a, b] = files.map((file) => {
  const rows = readFileSync(file, "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  assert.equal(rows.length, Number(readFileSync(file + ".complete", "utf8")));
  return rows;
});
assert.equal(a.length, b.length);
const key = {},
  pairs = [];
const visible = ({ answer, windows, events }) => ({ answer, windows, events });
for (const [i, left] of a.entries()) {
  const right = b[i];
  const { dialog, index, turn, fixture, mode } = left;
  assert.deepEqual(
    [dialog, index, fixture, mode],
    [right.dialog, right.index, right.fixture, right.mode],
  );
  const { truth, ...criteria } = turn;
  const { truth: other, ...second } = right.turn;
  assert.deepEqual(criteria, second);
  const sorted = (rows) => rows.map((row) => JSON.stringify(row)).sort();
  assert.deepEqual(sorted(truth), sorted(other));
  key[dialog] ??= randomInt(2);
  const [X, Y] = key[dialog] ? [right, left] : [left, right];
  pairs.push(
    JSON.stringify({ dialog, index, goal: left.goal, turn, X: visible(X), Y: visible(Y) }),
  );
}
const prefix = join(dirname(files[0]), randomUUID());
writeFileSync(prefix + ".key", JSON.stringify({ files, key }), { mode: 0o600 });
writeFileSync(prefix + ".blind.jsonl", pairs.join("\n") + "\n", { mode: 0o600 });
console.log(prefix + ".blind.jsonl");
