import copyPt from "../../i18n/pt";
import {
  Activity,
  Ban,
  BookOpen,
  CalendarClock,
  CalendarMinus,
  CalendarX,
  ChartNoAxesColumnDecreasing,
  ClipboardCheck,
  ClipboardList,
  DoorClosed,
  DoorOpen,
  FileClock,
  FileX,
  Flag,
  GraduationCap,
  Layers,
  Link2Off,
  MessageSquare,
  NotebookPen,
  Repeat2,
  Route,
  Signpost,
  UserRoundX,
  Users,
  type LucideIcon,
} from "lucide-react";
import { blockerRisk, type AttentionReason, type Risk } from "./attention-reasons";
import styles from "./formation-reason.module.css";

const riskIcons = {
  classClosed: DoorClosed,
  lowGrade: ChartNoAxesColumnDecreasing,
  incomplete: ClipboardList,
  continuityAssumed: ClipboardCheck,
  lowAttendance: CalendarX,
  missingAttendance: CalendarMinus,
  lowHealth: Activity,
  missingContract: FileX,
  earlyContractEnd: FileClock,
  change: Repeat2,
  unassigned: Signpost,
  leaving: DoorOpen,
  staff: Flag,
  material: BookOpen,
  other: MessageSquare,
} satisfies Record<Risk, LucideIcon>;

const placementIcons = new Map<string, LucideIcon>([
  [copyPt.teacherPendingAtEntryDate, Users],
  [copyPt.destinationClassUnavailable, Signpost],
  [copyPt.studentRegistrationIsNotActive, UserRoundX],
  [copyPt.setTheDestinationStage, Layers],
  [copyPt.stageDifferentFromTheRegularClassStage, Layers],
  [copyPt.continuityMustPreserveTheStage, Layers],
  [copyPt.continuitySameStageRequiresOriginDestinationPpt, Layers],
  [copyPt.advanceRequiresTheNextStageOfTheSameTrail, Route],
  [copyPt.originPathChangedReviewTheProposal, Route],
  [copyPt.repetitionShouldMaintainTheStage, Repeat2],
  [copyPt.confirmationOfPendingRepetence, Repeat2],
  [copyPt.pendingAcademicApproval, GraduationCap],
  [copyPt.thePptPlanOrAssessmentChangedAfterPublication, NotebookPen],
  [copyPt.newEntryCannotReplaceAnExistingLink, Link2Off],
  [copyPt.theProgrammedEntryChanged, CalendarClock],
  [copyPt.theEntrancePrecedesTheBeginningOfTheClass, CalendarClock],
  [copyPt.reviewTheDurationTheProposedDateHasPassed, CalendarClock],
  [copyPt.durationOutsideTheSchoolPeriod, CalendarClock],
]);

export function FormationReason({ reason }: { reason: AttentionReason }): ReactElement {
  const risk =
    reason.risk && Object.hasOwn(riskIcons, reason.risk)
      ? (reason.risk as Risk)
      : reason.blocker && blockerRisk(reason.blocker);
  const Icon = risk ? riskIcons[risk] : (placementIcons.get(reason.label) ?? Ban);
  return (
    <span className={styles.reason} data-blocking={reason.blocker ? true : undefined}>
      <Icon aria-hidden="true" size={15} />
      <span>{reason.label}</span>
    </span>
  );
}
import type { ReactElement } from "react";
