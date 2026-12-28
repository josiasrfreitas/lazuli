import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { connectionFetch } from "../../src/lib/connection-fetch.js";

afterEach(() => mock.restoreAll());

void test("a dropped connection is explained in Portuguese", async () => {
  mock.method(globalThis, "fetch", () => Promise.reject(new TypeError("Failed to fetch")));
  await assert.rejects(connectionFetch("/api/trpc"), /Sem conexão com o sistema/u);
});

void test("a cancelled read keeps its own error", async () => {
  const aborted = new DOMException("Aborted", "AbortError");
  mock.method(globalThis, "fetch", () => Promise.reject(aborted));
  await assert.rejects(
    connectionFetch("/api/trpc", { signal: AbortSignal.abort() }),
    (error) => error === aborted,
  );
});
