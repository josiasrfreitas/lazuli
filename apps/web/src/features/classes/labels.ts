import copyPt from "../../i18n/pt";
import { formatClassScheduleType, classOccupancyLevel } from "@lazuli/domain";

export function formatScheduleType(value: "REGULAR" | "PERSONALIZED" | "VIP"): string {
  return formatClassScheduleType(value);
}

export function formatFormat(value: "IN_PERSON" | "ONLINE"): string {
  return value === "IN_PERSON" ? copyPt.inPerson : copyPt.online;
}

const WEEKDAYS: Record<string, string> = {
  MONDAY: copyPt.mon,
  TUESDAY: copyPt.tue,
  WEDNESDAY: copyPt.wed,
  THURSDAY: copyPt.thu,
  FRIDAY: copyPt.fri,
  SATURDAY: copyPt.sat,
  SUNDAY: copyPt.sun,
};

const TIME_START = 11;
const TIME_END = 16;

export function formatClassScheduleTime(
  slots: readonly { weekday: string; startTime: Date; endTime: Date }[],
): string {
  return slots
    .map(
      (slot) =>
        `${WEEKDAYS[slot.weekday] ?? slot.weekday} ${slot.startTime.toISOString().slice(TIME_START, TIME_END)}–${slot.endTime.toISOString().slice(TIME_START, TIME_END)}`,
    )
    .join(", ");
}

export type ScheduleSlot = { weekday: string; startTime: Date; endTime: Date };
export function classScheduleGroups(slots: readonly ScheduleSlot[]): string[] {
  const groups = new Map<string, string[]>();
  for (const slot of slots) {
    const start = slot.startTime.toISOString().slice(TIME_START, TIME_END);
    const end = slot.endTime.toISOString().slice(TIME_START, TIME_END);
    const interval = `${start} - ${end}`;
    const days = groups.get(interval) ?? [];
    const day = WEEKDAYS[slot.weekday] ?? slot.weekday;
    if (!days.includes(day)) days.push(day);
    groups.set(interval, days);
  }
  return [...groups].map(([interval, days]) => `${days.join("/")} • ${interval}`);
}

export function formatClassSchedule(slots: readonly ScheduleSlot[]): string {
  return classScheduleGroups(slots).join(", ");
}

const OCCUPANCY_INDICATORS = {
  normal: { variant: "success", label: copyPt.quietOccupation },
  high: { variant: "destructive", label: copyPt.highOccupation },
  over: { variant: "over-capacity", label: copyPt.aboveCapacity },
} as const;
export function classOccupancyIndicator(
  occupancy: number,
  capacity?: number,
): {
  variant: "success" | "destructive" | "over-capacity";
  label: string;
} {
  return OCCUPANCY_INDICATORS[classOccupancyLevel(occupancy, capacity)];
}

export function formatTrackName(name: string): string {
  return name.replace(/\s+Main$/iu, "");
}
