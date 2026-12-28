import type { RouterOutputs } from "@lazuli/api";
import { continuityFits, type ContinuityKind } from "@lazuli/domain";
import { compactSchedule } from "~/features/class-formation/shared";
import {
  initialAnswer,
  offeredClasses,
  openProposal,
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

type Period = { start: string; end: string };
/** A class already over when the enrollment starts, or only opening after it, is not for it. */
export const inPeriod = (
  room: Pick<NextClass, "semesterStart" | "semesterEnd">,
  { start, end }: Period,
): boolean => room.semesterEnd >= start && room.semesterStart <= end;

/** The classes of the period first; only one of them can be the suggestion. */
export function offeredIn(
  study: Study | undefined,
  { period, ...scope }: { period: Period; kind: ContinuityKind; classes: readonly NextClass[] },
): OfferedClasses {
  if (!study) return { suggested: null, classes: [] };
  const { classes } = offeredClasses(study, scope);
  const now = classes.filter((room) => inPeriod(room, period));
  const fits = { origin: study.origin, kind: scope.kind };
  return {
    suggested: now.find((room) => continuityFits(fits, room)) ?? null,
    classes: [...now, ...classes.filter((room) => !now.includes(room))],
  };
}

/** The study being answered, or the first one; and how it goes on until somebody says. */
function standing(
  data: Continuity | undefined,
  going: Going | null,
): Pick<GoingOn, "study" | "kind"> & { classes: readonly NextClass[] } {
  const studies = data?.studies ?? [];
  const classes = data?.classes ?? [];
  const study = studies.find(({ progressId }) => progressId === going?.progressId) ?? studies[0];
  return { study, classes, kind: going?.kind ?? initialAnswer(study, classes).kind };
}
/** Where the student stands and the classes that take them, open or planned in the Formação. */
export function useGoing(state: SheetState, enabled: boolean): GoingOn {
  const { going } = state;
  const { studentId } = useLedger();
  const query = trpc.continuity.read.useQuery(
    { studentId },
    { enabled, staleTime: GOING_FRESH_MS },
  );
  const { data } = query;
  const { study, classes, kind } = standing(data, going);
  const offered = offeredIn(study, { period: enrollmentFrom(state), kind, classes });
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
      same: sameClass(study, room),
      stageId: room.scheduleType === "PERSONALIZED" ? targetStageId(study, { kind, room }) : null,
    },
    leaves: study.enrollmentId,
  };
}
type Answer = {
  study: Study;
  kind: ContinuityKind;
  room: NextClass | null;
  today: string;
  byHand: boolean;
};
/** Chooses a class with its first day; `byHand` false is only the suggestion. */
export function choose(
  state: SheetState,
  { study, kind, room, today, byHand }: Answer,
): SheetState {
  const { start } = enrollmentFrom(state);
  return goingTo(state, {
    going: answerWith(study, { kind, room }),
    name: room?.name ?? "",
    // In the same personalized class only the stage changes, and it changes now.
    // Nobody changes class in the past, however old the period of the enrollment is.
    from:
      room && !sameClass(study, room) ? [firstDayIn(room, start), today].toSorted().at(-1)! : today,
    byHand,
  });
}
/** What the Formação agreed, else the closest class, for this period. */
function roomFor(
  study: Study,
  scope: { period: Period; kind: ContinuityKind; classes: readonly NextClass[] },
): NextClass | null {
  const { suggested: best, classes } = offeredIn(study, scope);
  const agreed = classes.find(
    (item) => item.key === openProposal(study)?.classKey && inPeriod(item, scope.period),
  );
  if (agreed) return agreed;
  // Nobody changes stage in the middle of a semester unless that was decided.
  const timely =
    best !== null && (best.semesterStart > study.origin.semesterStart || study.decision !== null);
  return timely ? best : null;
}
/** Somebody chose, or wrote classes without a study behind them, or the move is already set. */
const isAnswered = ({ goingByHand, going, classes }: SheetState, { move }: Study): boolean =>
  goingByHand || (!going && classes.length > 0) || Boolean(move?.scheduled);
/** What the conversation opens with: what the Formação agreed, else the closest class. */
export function suggested(data: Continuity, state: SheetState): SheetState {
  const [study] = data.studies;
  if (!study || isAnswered(state, study)) return state;
  const { classes, today } = data;
  const { kind } = initialAnswer(study, classes);
  const room = roomFor(study, { period: enrollmentFrom(state), kind, classes });
  if (state.going && (state.going.room?.key ?? null) === (room?.key ?? null)) return state;
  return choose(state, { study, kind, room, today, byHand: false });
}

/** When and with whom; then the seats and what it is. Each part stays whole when the line breaks. */
export function roomDetail(room: NextClass, first: NextClass | null): [string, string] {
  const seats = room.capacity - room.taken;
  return [
    [
      room.slots.length > 0 ? compactSchedule(room.slots) : copyPt.timetableToSet,
      room.teacher ?? copyPt.continuityNoTeacher,
    ].join(" · "),
    [
      room.full ? copyPt.ledgerRoomFull : plural(seats, [copyPt.ledgerSeat, copyPt.ledgerSeats]),
      ...(room.classId ? [] : [copyPt.ledgerRoomPlanned]),
      ...(room.key === first?.key ? [copyPt.ledgerRoomSuggested] : []),
    ].join(" · "),
  ];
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
