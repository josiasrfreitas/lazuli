import assert from "node:assert/strict";
import { test } from "node:test";
import type { NextClass } from "../../src/features/continuity/continuity-model.js";
import { findRooms, type RoomOption } from "../../src/features/students/finance/class-search.js";

const TEACHERS = ["Camila Duarte", "José Antônio", "Renata Lima", null];
const DAYS = [["MONDAY", "WEDNESDAY"], ["TUESDAY", "THURSDAY"], ["SATURDAY"]] as const;
const HOURS = ["08:00", "14:00", "16:00", "19:30", "17:00"];
const STAGES = ["Connect 1", "Connect 4", "Essentials 2"];

/** Sixty classes, every teacher, day and hour among them. */
const ROOMS: RoomOption[] = Array.from({ length: 60 }, (_, index) => {
  const days = DAYS[index % DAYS.length]!;
  const startTime = HOURS[index % HOURS.length]!;
  const room = {
    key: `room-${index}`,
    classId: index % 10 === 0 ? null : `room-${index}`,
    name: `T${index}`,
    stage: STAGES[Math.floor(index / 4) % STAGES.length]!,
    semester: "2027.1",
    teacher: TEACHERS[index % TEACHERS.length]!,
    scheduleType: "GROUP",
    slots: days.map((weekday) => ({ weekday, startTime, endTime: "21:00" })),
  };
  return { key: room.key, name: room.name, room: room as object as NextClass };
});
const found = (typed: string): NextClass[] => findRooms(ROOMS, typed).map(({ room }) => room!);
const all = (typed: string, fits: (room: NextClass) => boolean): void => {
  const rooms = found(typed);
  assert.ok(rooms.length > 0, typed);
  assert.ok(
    rooms.every((room) => fits(room)),
    typed,
  );
  assert.equal(rooms.length, ROOMS.filter(({ room }) => fits(room!)).length, typed);
};
const on = (room: NextClass, day: string): boolean =>
  room.slots.some(({ weekday }) => weekday === day);
const at = (room: NextClass, time: string): boolean => room.slots[0]!.startTime === time;

void test("teacher, day, stage and hour find a class in any order and without accents", () => {
  const camila = (room: NextClass): boolean =>
    room.teacher === "Camila Duarte" && on(room, "MONDAY");
  all("camila seg", camila);
  all("SEGUNDA camila", camila);
  all("connect 4 16h", (room) => room.stage === "Connect 4" && at(room, "16:00"));
  all("16:00 4 connect", (room) => room.stage === "Connect 4" && at(room, "16:00"));
  all("ter qui", (room) => on(room, "TUESDAY") && on(room, "THURSDAY"));
  all("jose antonio", (room) => room.teacher === "José Antônio");
  all("19:30", (room) => at(room, "19:30"));
  all("sab", (room) => on(room, "SATURDAY"));
});

void test("a class without a teacher or still planned is found by those words", () => {
  all("professor a definir", (room) => room.teacher === null);
  all("planejada", (room) => room.classId === null);
  assert.deepEqual(found("turma que nao existe"), []);
  assert.equal(findRooms(ROOMS, "  ").length, ROOMS.length);
});

void test("before the details arrive, the code already finds the class", () => {
  const bare = ROOMS.map((option) => ({ ...option, room: null }));
  assert.deepEqual(
    findRooms(bare, "t17").map(({ key }) => key),
    ["room-17"],
  );
});
