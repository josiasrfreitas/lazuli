import assert from "node:assert/strict";
import { it } from "node:test";

import copyPt from "../../../src/i18n/pt";
import type { RegisteredStudent } from "../../../src/features/class-formation/student-details";
import {
  occupancy,
  roomsFor,
  type Board,
  type Person,
  type Room,
} from "../../../src/features/renewal-central/model";
import { mayChooseStage, stageChoices } from "../../../src/features/renewal-central/person-actions";
import { preparable } from "../../../src/features/renewal-central/prepare-button";
import { findPeople } from "../../../src/features/renewal-central/search";

const place = { semester: "s", filter: "todas" } as const;
const student = (values: Partial<RegisteredStudent>): RegisteredStudent => ({
  id: "x",
  name: "Aluno",
  status: "ACTIVE",
  birthDate: null,
  guardianName: null,
  current: [],
  entered: [],
  ...values,
});
const board = (values: Partial<Board> = {}): Board =>
  ({
    today: "2027-01-10",
    semester: { id: "s", name: "2027.1", start: "2027-02-01", end: "2027-06-30" },
    rooms: [],
    people: [
      { id: "p1", studentId: "s1", name: "Ana Maria Teste", roomId: null, birthDate: "2010-02-03" },
    ] as Person[],
    unprepared: [
      {
        studentId: "s2",
        name: "Ana Pendente",
        classId: "c",
        birthDate: "2011-05-06",
        preparable: true,
        reason: "",
      },
    ],
    ...values,
  }) as Board;
const search = { query: "ana", place, students: [], stale: false };

void it("shows who the board knows before the server answers", () => {
  const found = findPeople(board(), { ...search, stale: true });
  assert.deepEqual(
    found.map(({ label }) => label),
    ["Ana Maria Teste", "Ana Pendente"],
  );
  assert.ok("href" in found[0]!);
  assert.ok("studentId" in found[1]!);
});

void it("offers each registered student once, with what tells equal names apart", () => {
  const found = findPeople(board(), {
    ...search,
    students: [
      student({ id: "s2", name: "Ana Pendente", guardianName: "Rui" }),
      student({ id: "s3", name: "Ana Pendente", status: "SUSPENDED", birthDate: "2009-01-02" }),
      // Placed meanwhile: the board wins.
      student({ id: "s1", name: "Ana Maria Teste" }),
    ],
  });
  assert.deepEqual(
    found.map(({ id }) => id),
    ["p1", "s2", "s3"],
  );
  assert.equal(found[0]?.description, `${copyPt.noClass} · nasc. 03/02/2010`);
  assert.equal(
    found[1]?.description,
    `${copyPt.renewalIncludeHere} · ${copyPt.noCurrentClass} · resp. Rui`,
  );
  assert.equal(
    found[2]?.description,
    `${copyPt.renewalIncludeHere} · Trancado · ${copyPt.noCurrentClass} · nasc. 02/01/2009`,
  );
});

void it("says the class of who is already in the semester instead of inviting them", () => {
  const entered = [{ className: "MWB", entryDate: "2027-02-22" }];
  const students = [student({ id: "s3", name: "Ana Escolhida", entered })];
  const found = findPeople(board({ unprepared: [] }), { ...search, students });
  assert.equal(found.at(-1)?.description, "Já tem turma neste semestre · MWB, desde 22/02/2027");
});

void it("matches words in any order and drops an earlier answer that no longer fits", () => {
  const students = [student({ id: "s3", name: "Bruno" })];
  const typed = { ...search, query: "teste ana", students, stale: true };
  assert.deepEqual(
    findPeople(board(), typed).map(({ id }) => id),
    ["p1"],
  );
  assert.deepEqual(findPeople(board(), { ...search, query: "a" }), []);
});

void it("leads to the record once the semester is over", () => {
  const over = board({ today: "2027-07-10" });
  const [, other] = findPeople(over, search);
  assert.ok(other && "href" in other);
  assert.equal(other.href, "/alunos/s2");
});

void it("asks the stage of who never studied here, among every track", () => {
  assert.equal(mayChooseStage({ stageId: null, lastStage: null }), true);
  assert.equal(mayChooseStage({ stageId: null, lastStage: false }), true);
  assert.equal(mayChooseStage({ stageId: null, lastStage: true }), false);
  const stage = (id: string, trackId: string): Parameters<typeof stageChoices>[0][number] => ({
    id,
    name: id,
    trackId,
    sequence: 1,
    track: { name: trackId },
  });
  const stages = [stage("a1", "Adultos"), stage("k1", "Kids"), stage("k2", "Kids")];
  assert.deepEqual(
    stageChoices(stages, null).map(({ track, stages: { length } }) => [track, length]),
    [
      ["Adultos", 1],
      ["Kids", 2],
    ],
  );
  assert.equal(stageChoices(stages, "Kids").length, 1);
});

void it("counts to prepare only who the server would bring", () => {
  const [one] = board().unprepared;
  assert.equal(preparable({ unprepared: [one!, { ...one!, preparable: false }] }), 1);
});

const room = (id: string, values: Partial<Room>): Room =>
  ({ id, stageId: "e1", scheduleType: "REGULAR", capacity: 8, ...values }) as Room;

void it("offers full rooms after the others, and never a taken VIP room", () => {
  const rooms = [
    room("full", { taken: 8, vacant: 0 }),
    room("vip", { scheduleType: "VIP", capacity: 1, taken: 1, vacant: 0 }),
    room("free", { taken: 5, vacant: 3 }),
  ];
  const person = { roomId: null, stageId: "e1" } as Person;
  const offered = roomsFor(rooms, { person });
  assert.deepEqual(
    offered.map(({ id }) => id),
    ["free", "full"],
  );
  assert.equal(occupancy(offered[0]!, 1), "5/8");
  assert.equal(occupancy(offered[0]!, 4), "5/8, passa do limite");
  assert.equal(occupancy(offered[1]!, 1), "8/8, passa do limite");
});
