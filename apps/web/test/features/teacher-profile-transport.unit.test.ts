import assert from "node:assert/strict";
import { test } from "node:test";
import { createTRPCClient } from "../../src/lib/trpc.js";

void test("teacher details can arrive while academic metrics are still being computed", async (context) => {
  let releaseMetrics!: () => void;
  const pending = new Promise<void>((resolve) => {
    releaseMetrics = resolve;
  });
  let signalDispatch!: () => void;
  const dispatched = new Promise<void>((resolve) => {
    signalDispatch = resolve;
  });
  const requested: string[] = [];
  const id = "00000000-0000-4000-8000-000000000001";
  context.mock.method(globalThis, "fetch", async (input: string) => {
    const url = new URL(input, "http://localhost");
    const procedures = url.pathname.split("/").at(-1)!.split(",");
    requested.push(...procedures);
    if (requested.length === 2) signalDispatch();
    if (procedures.includes("teachers.metrics")) await pending;
    const results = procedures.map(() => ({ result: { data: { json: { id } } } }));
    return Response.json(url.searchParams.has("batch") ? results : results[0]);
  });
  const client = createTRPCClient();
  const metrics = client.teachers.metrics.query({ id });
  let detailsReady = false;
  const profile = client.teachers.profile.query({ id }).then(() => {
    detailsReady = true;
  });
  try {
    await dispatched;
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.ok(requested.includes("teachers.profile") && requested.includes("teachers.metrics"));
    assert.ok(detailsReady);
  } finally {
    releaseMetrics();
    await Promise.all([profile, metrics]);
  }
});
