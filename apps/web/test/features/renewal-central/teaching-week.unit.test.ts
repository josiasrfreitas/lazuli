import assert from "node:assert/strict";
import { it } from "node:test";

import type { RoomState } from "../../../src/features/renewal-central/model";
import { weekOf } from "../../../src/features/renewal-central/teaching-week";

type Slot = RoomState["room"]["slots"][number];
const slot = (weekday: Slot["weekday"], [startTime, endTime]: [string, string]): Slot => ({
  weekday,
  startTime,
  endTime,
});
const state = (id: string, slots: Slot[]): RoomState => ({
  room: { id, slots, scheduleType: id === "ppt" ? "PERSONALIZED" : "REGULAR" } as RoomState["room"],
  seats: [],
  short: 0,
  ready: false,
});

void it("puts each room at its hours, in order, with PPT first", () => {
  const { hours, unscheduled } = weekOf([
    state("regular", [slot("MONDAY", ["14:00", "15:00"]), slot("WEDNESDAY", ["09:00", "10:00"])]),
    state("ppt", [slot("MONDAY", ["14:00", "16:00"])]),
  ]);
  assert.deepEqual(
    hours.map(({ start }) => start),
    ["09:00", "14:00"],
  );
  assert.deepEqual(
    hours[1]?.byDay.get("MONDAY")?.map((place) => [place.state.room.id, place.endTime]),
    [
      ["ppt", "16:00"],
      ["regular", "15:00"],
    ],
  );
  assert.deepEqual(unscheduled, []);
});

void it("lists apart a room without hours or with hours the school does not teach in", () => {
  const { hours, unscheduled } = weekOf([
    state("none", []),
    state("late", [slot("SATURDAY", ["11:00", "13:00"])]),
  ]);
  assert.deepEqual(hours, []);
  assert.deepEqual(
    unscheduled.map(({ room }) => room.id),
    ["none", "late"],
  );
});
