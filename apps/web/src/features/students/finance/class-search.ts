import { normalizeSearch } from "@lazuli/domain";
import { compactSchedule } from "~/features/class-formation/shared";
import type { NextClass } from "~/features/continuity/continuity-model";
import copyPt from "../../../i18n/pt";

/** A class as the ledger knows it, with what the Formação adds when it has arrived. */
export type RoomOption = { key: string; name: string; room: NextClass | null };

const BREAKS = /[\s/·–-]+/u;
const words = (text: string): string[] =>
  text
    .split(BREAKS)
    .map((word) => normalizeSearch(word))
    .filter(Boolean);

/** "16:00" is also found by "16h" and "16h00". */
const hours = (time: string): string[] => [time, time.replace(":", "h"), `${time.split(":")[0]}h`];

/** Everything a class is known by: its code, stage, teacher, days and the hour it starts. */
function knownBy({ name, room }: RoomOption): string[] {
  if (!room) return words(name);
  const { slots } = room;
  return words(
    [
      name,
      room.stage ?? "",
      room.semester,
      room.teacher ?? copyPt.continuityNoTeacher,
      ...(slots.length > 0
        ? [compactSchedule(slots), compactSchedule(slots, "long")]
        : [copyPt.timetableToSet]),
      ...slots.flatMap(({ startTime }) => hours(startTime)),
      ...(room.scheduleType === "VIP" ? ["VIP"] : []),
      ...(room.classId ? [] : [copyPt.ledgerRoomPlanned]),
    ].join(" "),
  );
}

/** Every word typed begins some word of the class, in any order. */
export function findRooms(options: readonly RoomOption[], typed: string): RoomOption[] {
  const asked = words(typed);
  if (asked.length === 0) return [...options];
  return options.filter((option) => {
    const known = knownBy(option);
    return asked.every((word) => known.some((item) => item.startsWith(word)));
  });
}
