import type { RouterOutputs } from "@lazuli/api";
import type { ContinuityKind } from "@lazuli/domain";
import { compactSchedule } from "~/features/class-formation/shared";
import {
  initialAnswer,
  offeredClasses,
  sameClass,
  targetStageId,
  type Continuity,
  type NextClass,
  type OfferedClasses,
  type Study,
} from "~/features/continuity/continuity-model";
import { formatAttendancePercent } from "~/lib/format";
import { trpc } from "~/lib/trpc";
import copyPt from "../../../i18n/pt";
import { formatMessage } from "../../../i18n/format-message";
import { enrollmentFrom, firstDayIn, goingTo, type Going, type SheetState } from "./sheet-state";
import { useLedger } from "./store";
import { plural } from "./texts";
import { GOING_FRESH_MS } from "./warm-renewal";

export type GoingOn = {
  data: Continuity | undefined;
  study: Study | undefined;
  kind: ContinuityKind;
  offered: OfferedClasses;
  room: NextClass | null;
  /** The stage whose book comes next. */
  stageId: string | null;
  loading: boolean;
  failed: boolean;
  retry: () => void;
};

/** Where the student stands and the classes that take them, open or planned in the Formação. */
export function useGoing({ going }: SheetState, enabled: boolean): GoingOn {
  const { studentId } = useLedger();
  const query = trpc.continuity.read.useQuery(
    { studentId },
    { enabled, staleTime: GOING_FRESH_MS },
  );
  const { data } = query;
  const study =
    data?.studies.find(({ progressId }) => progressId === going?.progressId) ?? data?.studies[0];
  const classes = data?.classes ?? [];
  const kind = going?.kind ?? initialAnswer(study, classes).kind;
  const offered = offeredClasses(study, { kind, classes });
  const room = offered.classes.find(({ key }) => key === going?.room?.key) ?? null;
  return {
    data,
    study,
    kind,
    offered,
    room,
    stageId: data ? targetStageId(study, { kind, room, entry: data.entry }) : null,
    loading: enabled && query.isPending,
    failed: query.isError && !data,
    retry: () => void query.refetch(),
  };
}

export function answerWith(
  study: Study,
  { kind, room }: { kind: ContinuityKind; room: NextClass | null },
): Going {
  return {
    progressId: study.progressId,
    kind,
    room: room && {
      key: room.key,
      target: room.classId ? { classId: room.classId } : { planId: room.planId ?? room.key },
      opensOn: room.opensOn,
      closesOn: room.semesterEnd,
    },
  };
}
/** Chooses a class with its first day; `byHand` false is only the suggestion. */
export function choose(
  state: SheetState,
  study: Study,
  answer: { kind: ContinuityKind; room: NextClass | null; today: string; byHand: boolean },
): SheetState {
  const { kind, room, today, byHand } = answer;
  const { start } = enrollmentFrom(state, undefined);
  return goingTo(state, {
    going: answerWith(study, { kind, room }),
    name: room?.name ?? "",
    // In the same personalized class only the stage changes, and it changes now.
    from: room && !sameClass(study, room) ? firstDayIn(room, start) : today,
    byHand,
  });
}
/** What the conversation opens with: what the Formação agreed, else the closest class. */
export function suggested(data: Continuity, state: SheetState): SheetState {
  const [study] = data.studies;
  if (!study || state.goingByHand || state.going) return state;
  if (study.move?.scheduled) return state;
  const { kind, key } = initialAnswer(study, data.classes);
  const { classes } = offeredClasses(study, { kind, classes: data.classes });
  const room = classes.find((item) => item.key === key) ?? null;
  return choose(state, study, { kind, room, today: data.today, byHand: false });
}

/** When, with whom and how many seats: what tells one class from another. */
export function roomDetail(room: NextClass, first: NextClass | null): string {
  const seats = room.capacity - room.taken;
  return [
    room.semester,
    room.slots.length > 0 ? compactSchedule(room.slots) : copyPt.timetableToSet,
    room.teacher ?? copyPt.continuityNoTeacher,
    room.full ? copyPt.ledgerRoomFull : plural(seats, [copyPt.ledgerSeat, copyPt.ledgerSeats]),
    ...(room.classId ? [] : [copyPt.ledgerRoomPlanned]),
    ...(room.key === first?.key ? [copyPt.ledgerRoomSuggested] : []),
  ].join(" · ");
}
type Result = RouterOutputs["continuity"]["read"]["studies"][number];
const score = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });
/** "Connect 3 · Aprovado · média 8,1 · frequência 92%". */
export function standingText({ stage, decision, academics }: Result): string {
  let result: string = academics.gradesIncomplete ? copyPt.continuityNoResult : copyPt.toConfirm;
  if (decision) result = decision === "APPROVED" ? copyPt.continuityApproved : copyPt.repeatStage2;
  const { gradeAverage, attendance } = academics;
  return [
    stage.name,
    result,
    ...(gradeAverage === null
      ? []
      : [formatMessage(copyPt.ledgerAverageIs, score.format(gradeAverage))]),
    ...(attendance === null
      ? []
      : [formatMessage(copyPt.ledgerAttendanceIs, formatAttendancePercent(attendance))]),
  ].join(" · ");
}
