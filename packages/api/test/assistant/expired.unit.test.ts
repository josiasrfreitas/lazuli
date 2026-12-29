import assert from "node:assert/strict";
import { it } from "node:test";
import { againIfExpired } from "../../src/assistant/expired.js";

const failing =
  (code: string, seen: { reads: number; failures: number }) => (): Promise<string> => {
    seen.reads++;
    return seen.reads > seen.failures
      ? Promise.resolve("lido")
      : Promise.reject(Object.assign(new Error("database"), { code }));
  };

void it("reads once more after an expired transaction, and only then", async () => {
  const { signal } = new AbortController();
  const once = { reads: 0, failures: 1 };
  assert.equal(await againIfExpired(failing("P2028", once), signal), "lido");
  const twice = { reads: 0, failures: 2 };
  await assert.rejects(againIfExpired(failing("P2028", twice), signal), /database/u);
  assert.equal(twice.reads, 2);
  const other = { reads: 0, failures: 1 };
  await assert.rejects(againIfExpired(failing("P2002", other), signal), /database/u);
  assert.equal(other.reads, 1);
  const cancelled = { reads: 0, failures: 1 };
  await assert.rejects(againIfExpired(failing("P2028", cancelled), AbortSignal.abort()), {
    name: "AbortError",
  });
  assert.equal(cancelled.reads, 1);
});
