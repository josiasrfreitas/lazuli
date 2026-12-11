import assert from "node:assert/strict";
import { it } from "node:test";
import { guidanceCommands, pageCommands } from "../../src/features/command-palette/catalog.js";
import { rankCommands } from "../../src/features/command-palette/model.js";
import {
  dismissHint,
  markTourSeen,
  nearestPresentStep,
  parseGuidanceMemory,
  restoreHints,
  stepPosition,
  withGuideRequest,
  withoutGuideRequest,
  type TourStep,
} from "../../src/features/guidance/model.js";
import { tours } from "../../src/features/guidance/registry.js";

const steps: TourStep[] = ["a", "b", "c", "d"].map((anchor) => ({
  anchor,
  title: anchor,
  body: anchor,
}));

const isPresent = (anchor: string): boolean => anchor === "b" || anchor === "d";

void it("skips steps whose anchor is not on screen, in both directions", () => {
  assert.equal(nearestPresentStep(steps, { from: 0, direction: 1, isPresent }), 1);
  assert.equal(nearestPresentStep(steps, { from: 2, direction: 1, isPresent }), 3);
  assert.equal(nearestPresentStep(steps, { from: 2, direction: -1, isPresent }), 1);
  assert.equal(nearestPresentStep(steps, { from: 0, direction: -1, isPresent }), null);
  assert.equal(nearestPresentStep(steps, { from: 0, direction: 1, isPresent: () => false }), null);
  assert.deepEqual(stepPosition(steps, { index: 3, isPresent }), { current: 2, total: 2 });
});

void it("treats missing or corrupt storage as nothing seen", () => {
  const empty = { seenTours: [], dismissedHints: [] };
  assert.deepEqual(parseGuidanceMemory(null), empty);
  assert.deepEqual(parseGuidanceMemory("{not json"), empty);
  assert.deepEqual(parseGuidanceMemory("[1,2]"), empty);
  assert.deepEqual(parseGuidanceMemory('{"seenTours":["x",3,"x"],"dismissedHints":"y"}'), {
    seenTours: ["x"],
    dismissedHints: [],
  });
});

void it("remembers tours and hints once and restores every dismissed hint", () => {
  const seen = markTourSeen(parseGuidanceMemory(null), "matricula");
  assert.deepEqual(seen.seenTours, ["matricula"]);
  assert.equal(markTourSeen(seen, "matricula"), seen);
  const dismissed = dismissHint(dismissHint(seen, "a"), "b");
  assert.deepEqual(dismissed.dismissedHints, ["a", "b"]);
  assert.deepEqual(restoreHints(dismissed), { seenTours: ["matricula"], dismissedHints: [] });
});

void it("adds and consumes the guide request without losing other parameters", () => {
  assert.equal(withGuideRequest("/alunos", "matricula"), "/alunos?guia=matricula");
  assert.equal(
    withGuideRequest("/turmas/formacao?visao=review", "x"),
    "/turmas/formacao?visao=review&guia=x",
  );
  assert.equal(
    withoutGuideRequest("/alunos/1", "secao=financeiro&guia=dicas"),
    "/alunos/1?secao=financeiro",
  );
  assert.equal(withoutGuideRequest("/alunos", "guia=matricula"), "/alunos");
});

void it("keeps tour ids and each tour's anchors unique", () => {
  const ids = tours.map((tour) => tour.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const tour of tours) {
    const anchors = tour.steps.map((step) => step.anchor);
    assert.equal(new Set(anchors).size, anchors.length, tour.id);
    assert.ok(tour.entry.startsWith("/"), tour.id);
  }
});

void it("offers tours to staff searching for help without outranking the pages they name", () => {
  const location = "/alunos/1?secao=financeiro";
  const commands = [...pageCommands("ADMIN"), ...guidanceCommands("ADMIN", location)];
  const top = (query: string): string | undefined =>
    rankCommands(commands, { query, context: { pathname: "/" } })[0]?.href;
  assert.equal(top("como funciona"), "/alunos?guia=matricula");
  assert.equal(top("matrícula"), "/alunos");
  assert.equal(top("rematrícula"), "/contratos");
  assert.equal(top("vínculos"), "/turmas/formacao?visao=review&guia=revisao-vinculos");
  assert.equal(top("mostrar dicas"), "/alunos/1?secao=financeiro&guia=dicas");
  assert.deepEqual(guidanceCommands("TEACHER", location), []);
});
