import assert from "node:assert/strict";
import { test } from "node:test";
import { createPeriodicTasks, type PeriodicTaskDefinition } from "../src/periodic-tasks.js";
import { ConcurrencyLimitStrategy } from "@lazuli/integrations/hatchet";

void test("registers recurring business work with stable schedules and replica-wide exclusion", () => {
  const definitions: PeriodicTaskDefinition[] = [];
  const hatchet = {
    task: (definition: (typeof definitions)[number]) => {
      definitions.push(definition);
      return definition;
    },
  };
  const workflows = createPeriodicTasks(hatchet);
  assert.equal(workflows.length, 6);
  assert.deepEqual(
    definitions.map(({ name, onCrons }) => ({ name, onCrons })),
    [
      { name: "expense-forecast-extend", onCrons: ["0 15 3 * * *"] },
      { name: "enrollment-actions-process", onCrons: ["0 5 3 * * *"] },
      { name: "files-recover", onCrons: ["0 10 6 * * *"] },
      { name: "student-health-refresh", onCrons: ["0 20 6 * * *"] },
      { name: "calendar-reconcile", onCrons: ["0 0 6 * * *"] },
      { name: "stage-plans-ensure", onCrons: ["0 25 3 * * *"] },
    ],
  );
  for (const definition of definitions) {
    assert.deepEqual(definition.concurrency, {
      expression: '"singleton"',
      maxRuns: 1,
      limitStrategy: ConcurrencyLimitStrategy.CANCEL_NEWEST,
    });
    assert.equal(definition.retries, 0);
  }
});
