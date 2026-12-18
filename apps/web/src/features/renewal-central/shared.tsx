import type { ReactElement } from "react";

import Link from "next/link";

import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import type { Central } from "./data";
import { centralHref } from "./location";
import { roomSchedule, type Room } from "./model";

export const isGone = (error: { data?: { code: string } | null | undefined } | null): boolean =>
  error?.data?.code === "NOT_FOUND";

export function roomSentence(room: Room): string {
  const when = roomSchedule(room, "long");
  return room.teacher
    ? formatMessage(copyPt.renewalWithTeacher, when, room.teacher)
    : `${when}, ${copyPt.teacherTbd2}`;
}

export const homeItem = ({
  board,
  place,
}: Central): { id: string; label: string; render: ReactElement } => ({
  id: "central",
  label: board ? formatMessage(copyPt.renewalOf, board.semester.name) : copyPt.reEnrollment,
  render: <Link href={centralHref(place)} />,
});
