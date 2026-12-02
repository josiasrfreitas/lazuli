import assert from "node:assert/strict";
import { it } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Retention } from "../../src/features/pedagogical-analytics/model.js";
import { Departure } from "../../src/features/pedagogical-analytics/retention-panels.js";

const reference: Retention = {
  id: "reference",
  period: "2026.1",
  previous: "2025.2",
  start: "2026-01-01",
  end: "2026-06-30",
  groupId: "school",
  label: "Toda a escola",
  base: 11,
  exited: 3,
  transferred: 0,
  both: 8,
  entrants: 0,
  entrantExits: 0,
  originOnly: 3,
  pending: 0,
  terminated: 0,
  due: 0,
  renewed: 0,
};

function departure(exited: number): string {
  const current = { ...reference, id: "current", previous: "2026.1", period: "2026.2", exited };
  return renderToStaticMarkup(
    createElement(Departure, {
      item: { groupId: "school", label: "Toda a escola", current, history: [reference, current] },
      hasHistory: true,
      historyFailed: false,
    }),
  );
}

void it("highlights a record rate only when the increase represents more than one pupil", () => {
  assert.match(departure(4), /data-high="false"/);
  assert.match(departure(5), /data-high="true"/);
});
