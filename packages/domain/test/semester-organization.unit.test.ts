import assert from "node:assert/strict";
import { it } from "node:test";
import {
  assumesContinuityWithoutRecords,
  semesterPlacementBlockers,
  type SemesterEligibility,
} from "../src/semester-organization.js";
const eligible: SemesterEligibility = {
  semesterId: "next-semester",
  entryOn: "2027-01-04",
  studentActive: true,
  mode: "ADVANCE",
  stage: { id: "C2", trackId: "connect" },
  source: {
    semesterId: "current-semester",
    active: true,
    stageId: "C1",
    trackId: "connect",
    nextStageId: "C2",
    scheduleType: "REGULAR",
    decision: "APPROVED",
    confirmed: true,
    gradesRecorded: true,
  },
  plan: {
    scheduleType: "REGULAR",
    sharedStageId: "C2",
    teacherReady: true,
    active: true,
  },
};
void it("accepts a pedagogically confirmed next stage without time preferences", () => {
  assert.deepEqual(semesterPlacementBlockers(eligible), []);
});
void it("blocks missing teacher and unconfirmed academic progression independently", () => {
  assert.deepEqual(
    semesterPlacementBlockers({ ...eligible, plan: { ...eligible.plan!, teacherReady: false } }),
    ["Docente pendente na data de entrada"],
  );
  assert.deepEqual(
    semesterPlacementBlockers({ ...eligible, source: { ...eligible.source!, confirmed: false } }),
    ["Aprovação pedagógica pendente"],
  );
});
void it("rejects an invented terminal successor or a skip even when the source was approved", () => {
  assert.deepEqual(
    semesterPlacementBlockers({
      ...eligible,
      stage: { id: "C2", trackId: "another-track" },
    }),
    ["Avanço exige o próximo estágio da mesma trilha"],
  );
  assert.deepEqual(
    semesterPlacementBlockers({
      ...eligible,
      stage: { id: "C3", trackId: "connect" },
      plan: { ...eligible.plan!, sharedStageId: "C3" },
    }),
    ["Avanço exige o próximo estágio da mesma trilha"],
  );
  assert.deepEqual(
    semesterPlacementBlockers({
      ...eligible,
      source: { ...eligible.source!, nextStageId: null },
    }),
    ["Avanço exige o próximo estágio da mesma trilha"],
  );
});
void it("requires PPT on both sides for continuing an unfinished attempt", () => {
  assert.deepEqual(
    semesterPlacementBlockers({
      ...eligible,
      mode: "CONTINUE",
      stage: { id: "C1", trackId: "connect" },
      plan: { ...eligible.plan!, sharedStageId: "C1" },
    }),
    ["Continuidade no mesmo estágio exige origem e destino PPT"],
  );
});

void it("permits a current-semester transfer and only PPT continuity across semesters", () => {
  const continuation: SemesterEligibility = {
    ...eligible,
    mode: "CONTINUE",
    stage: { id: "C1", trackId: "connect" },
    plan: { ...eligible.plan!, sharedStageId: "C1" },
  };
  assert.deepEqual(
    semesterPlacementBlockers({ ...continuation, semesterId: "current-semester" }),
    [],
  );
  assert.deepEqual(
    semesterPlacementBlockers({
      ...continuation,
      source: { ...continuation.source!, scheduleType: "PERSONALIZED" },
      plan: { ...continuation.plan!, scheduleType: "PERSONALIZED" },
    }),
    [],
  );
  assert.deepEqual(semesterPlacementBlockers({ ...continuation, mode: "REPEAT" }), [
    "Confirmação de repetência pendente",
  ]);
  assert.deepEqual(
    semesterPlacementBlockers({
      ...continuation,
      mode: "REPEAT",
      source: { ...continuation.source!, decision: "REPEAT" },
    }),
    [],
  );
});

const withoutRecords: SemesterEligibility = {
  ...eligible,
  source: { ...eligible.source!, decision: null, confirmed: false, gradesRecorded: false },
};

void it("assumes continuity when the source stage has no grade and no decision", () => {
  assert.deepEqual(semesterPlacementBlockers(withoutRecords), []);
  assert.equal(assumesContinuityWithoutRecords(withoutRecords), true);
  const repeat: SemesterEligibility = {
    ...withoutRecords,
    mode: "REPEAT",
    stage: { id: "C1", trackId: "connect" },
    plan: { ...withoutRecords.plan!, sharedStageId: "C1" },
  };
  assert.deepEqual(semesterPlacementBlockers(repeat), []);
  assert.equal(assumesContinuityWithoutRecords(repeat), true);
});

void it("still enforces stage progression when continuity is assumed without records", () => {
  assert.deepEqual(
    semesterPlacementBlockers({
      ...withoutRecords,
      stage: { id: "C3", trackId: "connect" },
      plan: { ...withoutRecords.plan!, sharedStageId: "C3" },
    }),
    ["Avanço exige o próximo estágio da mesma trilha"],
  );
  assert.deepEqual(
    semesterPlacementBlockers({
      ...withoutRecords,
      mode: "REPEAT",
      stage: { id: "C2", trackId: "connect" },
    }),
    ["Repetência deve manter o estágio"],
  );
});

void it("keeps requiring a confirmed decision once any grade or decision is recorded", () => {
  const partial = { ...withoutRecords.source!, gradesRecorded: true };
  assert.deepEqual(semesterPlacementBlockers({ ...withoutRecords, source: partial }), [
    "Aprovação pedagógica pendente",
  ]);
  assert.equal(assumesContinuityWithoutRecords({ ...withoutRecords, source: partial }), false);
  assert.deepEqual(
    semesterPlacementBlockers({
      ...withoutRecords,
      mode: "REPEAT",
      stage: { id: "C1", trackId: "connect" },
      plan: { ...withoutRecords.plan!, sharedStageId: "C1" },
      source: partial,
    }),
    ["Confirmação de repetência pendente"],
  );
  const decided = { ...withoutRecords.source!, decision: "REPEAT" };
  assert.deepEqual(semesterPlacementBlockers({ ...withoutRecords, source: decided }), [
    "Aprovação pedagógica pendente",
  ]);
  assert.equal(assumesContinuityWithoutRecords({ ...withoutRecords, source: decided }), false);
});

void it("does not mark continuation or new entries as assumed continuity", () => {
  assert.equal(
    assumesContinuityWithoutRecords({
      ...withoutRecords,
      mode: "CONTINUE",
      stage: { id: "C1", trackId: "connect" },
    }),
    false,
  );
  assert.equal(
    assumesContinuityWithoutRecords({ ...withoutRecords, mode: "ENTRY", source: null }),
    false,
  );
});

void it("accepts explicit track changes at any stage with academic approval", () => {
  const source = { ...eligible.source!, nextStageId: null };
  const change = { ...eligible, source, changeTrack: true, stage: { id: "C2", trackId: "other" } };
  assert.deepEqual(semesterPlacementBlockers(change), []);
  assert.deepEqual(
    semesterPlacementBlockers({ ...change, source: { ...source, confirmed: false } }),
    ["Aprovação pedagógica pendente"],
  );
  assert.deepEqual(semesterPlacementBlockers({ ...change, source: eligible.source }), []);
  assert.deepEqual(
    semesterPlacementBlockers({ ...change, source: eligible.source, changeTrack: false }),
    ["Avanço exige o próximo estágio da mesma trilha"],
  );
  assert.ok(semesterPlacementBlockers({ ...change, changeTrack: false }).length);
});
