import copyPt from "../../i18n/pt";
import type { ReactElement } from "react";
import type { RouterOutputs } from "@lazuli/api";
import { ToastAlert } from "@lazuli/ui";
import { dateLabel } from "./format";
import { purposes } from "../appointments/shared";

const IMPACT_PREVIEW_LIMIT = 6;

export function DepartureImpact({ impact, date }: DepartureImpactInput): ReactElement {
  return (
    <>
      <ToastAlert variant="warning">
        <p className="font-semibold">
          {impact.commitments.length + impact.appointments.length}{" "}
          {impact.commitments.length + impact.appointments.length === 1
            ? copyPt.affectedEncounter
            : copyPt.affectedMeetings}{" "}
          {copyPt.from2} {dateLabel(date)}
        </p>
        <p>
          {impact.revokedSubstitutions}{" "}
          {impact.revokedSubstitutions === 1
            ? copyPt.futureReplacementWillBeUndone
            : copyPt.futureReplacementsWillBeUndone}
          {copyPt.suffixIncludingWhenTheReplacementContinuesToAct}
        </p>
      </ToastAlert>
      {impact.commitments.length > 0 && (
        <div className="grid gap-2">
          <h3 className="text-control font-semibold">{copyPt.commitmentsThatNeedCoverage}</h3>
          <DepartureCommitmentList impact={impact} />
          {impact.commitments.length > IMPACT_PREVIEW_LIMIT && (
            <p className="text-caption text-muted-foreground">
              {copyPt.andMore} {impact.commitments.length - IMPACT_PREVIEW_LIMIT}{" "}
              {copyPt.sessionsTheFullListWillBeAvailableUnderPending}
            </p>
          )}
        </div>
      )}
      <DepartureAppointments impact={impact} />
      <p className="text-caption text-muted-foreground">
        {copyPt.youCanConfirmNowRecomposeCoverageRecordsArePreserved}
      </p>
    </>
  );
}

function DepartureAppointments({ impact }: DepartureCommitmentListProps): ReactElement | null {
  if (impact.appointments.length === 0) return null;
  return (
    <div className="grid gap-2">
      <h3 className="text-control font-semibold">{copyPt.caresThatNeedRescheduling}</h3>
      <ul className="divide-y divide-border text-caption">
        {impact.appointments.slice(0, IMPACT_PREVIEW_LIMIT).map((row) => (
          <li key={row.id} className="flex flex-wrap justify-between gap-2 py-2">
            <span className="font-medium">
              {row.studentName} · {purposes[row.purpose]}
            </span>
            <span className="font-numeric text-muted-foreground">
              {dateLabel(row.date)} · {row.startTime}–{row.endTime}
            </span>
          </li>
        ))}
      </ul>
      {impact.appointments.length > IMPACT_PREVIEW_LIMIT && (
        <p className="text-caption text-muted-foreground">
          {copyPt.andMore} {impact.appointments.length - IMPACT_PREVIEW_LIMIT}{" "}
          {copyPt.appointmentsInThePendingOfTeachers}
        </p>
      )}
    </div>
  );
}

type DepartureCommitmentListProps = { impact: RouterOutputs["teachers"]["previewDeparture"] };
function DepartureCommitmentList(props: DepartureCommitmentListProps): ReactElement {
  return (
    <ul className="divide-y divide-border text-caption">
      {props.impact.commitments.slice(0, IMPACT_PREVIEW_LIMIT).map((row) => (
        <li
          key={`${row.classId}:${row.slotId ?? row.sessionId}:${row.date}`}
          className="flex flex-wrap justify-between gap-2 py-2"
        >
          <span className="font-medium">{row.classCode}</span>
          <span className="font-numeric text-muted-foreground">
            {dateLabel(row.date)} · {row.startTime}–{row.endTime}
          </span>
        </li>
      ))}
    </ul>
  );
}

type DepartureImpactInput = {
  impact: RouterOutputs["teachers"]["previewDeparture"];
  date: string;
};
