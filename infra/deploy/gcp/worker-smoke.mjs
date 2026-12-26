// Mounted only by smoke.sh in a network-disabled container, outside the build context.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { isMainThread } from "node:worker_threads";

if (isMainThread && process.cwd() === "/app/apps/worker") {
  assert.equal(process.env.HATCHET_CLIENT_TOKEN, "synthetic");
  const { HatchetClient } = await import("@hatchet-dev/typescript-sdk");
  const marker = "/tmp/lazuli-worker-ready";
  const running = Promise.withResolvers();
  const deadline = setTimeout(() => assert.fail("Worker shutdown timed out"), 90_000);
  let signaled = false;
  process.on("exit", () => {
    assert.ok(signaled && !existsSync(marker), "Incomplete readiness cycle");
  });

  // Inspect definitions only. No callback is invoked and no client connects.
  HatchetClient.init = ({ namespace }) => {
    assert.equal(namespace, `lazuli-${process.env.LAZULI_ENV}`);
    return {
      task: ({ name, onCrons, retries, concurrency }) => ({ name, onCrons, retries, concurrency }),
      worker(name, { workflows, slots, durableSlots, handleKill }) {
        assert.deepEqual([name, slots, durableSlots, handleKill], ["school", 1, 1, false]);
        assert.equal(workflows.length, 14);
        assert.equal(new Set(workflows.map((task) => task.name)).size, 14);
        const scheduled = workflows.filter((task) => task.onCrons);
        assert.equal(scheduled.length, 6);
        for (const task of scheduled) {
          assert.equal(task.onCrons.length, 1);
          assert.equal(task.retries, 0);
          assert.equal(task.concurrency.maxRuns, 1);
        }
        return {
          start: () => running.promise,
          async waitUntilReady() {
            const poll = setInterval(() => {
              if (!existsSync(marker)) return;
              clearInterval(poll);
              signaled = true;
              process.kill(process.pid, "SIGTERM");
            }, 50);
          },
          async stop() {
            assert.ok(signaled);
            clearTimeout(deadline);
            running.resolve();
          },
        };
      },
    };
  };
}
