import { formationTeachingDay } from "@lazuli/domain";

import type { RoomState } from "./model";

export const TEACHING_WEEK = [
  "MONDAY",
  "TUESDAY",
  "WEDNESDAY",
  "THURSDAY",
  "FRIDAY",
  "SATURDAY",
] as const;
export type TeachingDay = (typeof TEACHING_WEEK)[number];
export type WeekPlace = { state: RoomState; endTime: string };
export type WeekHour = { start: string; byDay: ReadonlyMap<TeachingDay, readonly WeekPlace[]> };

const isPpt = ({ room }: RoomState): boolean => room.scheduleType === "PERSONALIZED";

/** The usual hours of the rooms, PPT first. Holidays and real lesson dates are another matter. */
export function weekOf(states: readonly RoomState[]): {
  hours: WeekHour[];
  /** No hours yet, or some the school does not teach in. */
  unscheduled: RoomState[];
} {
  const byStart = new Map<string, Map<TeachingDay, WeekPlace[]>>();
  const unscheduled: RoomState[] = [];
  for (const state of states.toSorted((one, other) => Number(isPpt(other)) - Number(isPpt(one)))) {
    const { slots } = state.room;
    if (slots.length === 0 || slots.some((slot) => !formationTeachingDay(slot)))
      unscheduled.push(state);
    for (const slot of slots) {
      const day = formationTeachingDay(slot);
      if (!day) continue;
      const byDay = byStart.get(slot.startTime) ?? new Map<TeachingDay, WeekPlace[]>();
      byDay.set(day, [...(byDay.get(day) ?? []), { state, endTime: slot.endTime }]);
      byStart.set(slot.startTime, byDay);
    }
  }
  return {
    hours: [...byStart.entries()]
      .toSorted(([one], [other]) => one.localeCompare(other))
      .map(([start, byDay]) => ({ start, byDay })),
    unscheduled,
  };
}
