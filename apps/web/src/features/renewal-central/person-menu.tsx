"use client";

import { useState, type ReactElement } from "react";

import Link from "next/link";

import { hasFormationSignal } from "@lazuli/domain";
import { Badge, Button } from "@lazuli/ui";

import copyPt from "../../i18n/pt";
import { CaseForm } from "~/features/class-formation/case-form";
import { MovementForm } from "~/features/class-formation/movement-dialog";
import { PlacementDateDialog } from "~/features/class-formation/placement-date-dialog";
import { PlacementForm } from "~/features/class-formation/placement-form";
import { ReasonDialog } from "~/features/class-formation/reason-dialog";
import { dateOnly, useOrganizationRefresh } from "~/features/class-formation/shared";
import { say } from "./commands";
import { mayWithdraw, type OrganizationBoard, type Placement } from "./formation";
import type { Person } from "./model";
import { ActionMenu, MenuAction } from "./room-menu";

type Task = "proposal" | "date" | "move" | "withdraw" | "decline" | CaseRecord;
/** What the team writes about the case, beside the risk that has a button of its own. */
type CaseRecord = "intervention" | "schedule" | "unblock";

const isStudying = (row: Placement): boolean =>
  row.enrollmentId !== null && row.entryStatus !== "SCHEDULED" && row.entryStatus !== "CANCELLED";

/** What the server accepts for this person now. It still decides. */
export function tasksOf(
  row: Placement,
  { formation, today }: { formation: OrganizationBoard; today: string },
): Task[] {
  if (row.declinedAt || today > dateOnly(formation.semester.endDate)) return [];
  if (!row.publishedAt) return row.stageId ? ["proposal", "date"] : ["proposal"];
  if (mayWithdraw(row, { formation, today }))
    return today >= dateOnly(formation.semester.startDate)
      ? ["move", "withdraw"]
      : ["move", "withdraw", "decline"];
  return isStudying(row) ? ["move"] : [];
}

/** An intervention answers a signal, so it needs one; the server refuses it otherwise. */
export function recordsOf(row: Placement): CaseRecord[] {
  if (row.declinedAt) return [];
  return [
    ...(hasFormationSignal(row) ? (["intervention"] as const) : []),
    row.attentionNote ? "unblock" : "schedule",
  ];
}

const LABELS: Record<Task, string> = {
  proposal: copyPt.renewalReviewProposal,
  intervention: copyPt.registerIntervention,
  schedule: copyPt.timeChangeRisk,
  unblock: copyPt.solveDeficiency,
  date: copyPt.renewalChangeEntryDate,
  move: copyPt.renewalChangePublished,
  withdraw: copyPt.undoPublication,
  decline: copyPt.renewalWillNotContinue,
};

function RecordForm({
  task,
  row,
  onClose,
}: {
  task: CaseRecord;
  row: Placement;
  onClose: () => void;
}): ReactElement {
  const refresh = useOrganizationRefresh();
  return (
    <CaseForm
      description={row.studentName}
      financeHref={`/alunos/${row.studentId}?secao=financeiro`}
      hasBlock={Boolean(row.attentionNote)}
      hasRequest={row.continuity === "CHANGE"}
      hasRisk={row.exitRiskActive || row.continuity === "LEAVING"}
      id={row.id}
      mode={task === "intervention" ? "intervention" : "signal"}
      onClose={onClose}
      onSaved={async () => {
        await refresh();
        say(copyPt.renewalRecorded);
      }}
      risks={row.risks}
      semesterId={row.semesterId}
      version={row.version}
      {...(task === "schedule" ? { initialKind: "SCHEDULE_RISK" as const } : {})}
      {...(task === "unblock" ? { initialKind: "UNBLOCK" as const } : {})}
    />
  );
}

function TaskForm({
  task,
  row,
  formation,
  onClose,
}: {
  task: Task;
  row: Placement;
  formation: OrganizationBoard;
  onClose: () => void;
}): ReactElement {
  if (task === "date")
    return (
      <PlacementDateDialog
        board={formation}
        onClose={onClose}
        onFeedback={() => say(copyPt.renewalDateChanged)}
        row={row}
      />
    );
  if (task === "proposal")
    return (
      <PlacementForm
        board={formation}
        onClose={onClose}
        onFeedback={say}
        row={row}
        studentId={row.studentId}
      />
    );
  if (task === "intervention" || task === "schedule" || task === "unblock")
    return <RecordForm onClose={onClose} row={row} task={task} />;
  if (task === "withdraw")
    return <ReasonDialog action="withdraw" board={formation} onClose={onClose} row={row} />;
  return (
    <MovementForm board={formation} decline={task === "decline"} onClose={onClose} rows={[row]} />
  );
}

function Tasks({
  row,
  formation,
  today,
}: {
  row: Placement;
  formation: OrganizationBoard;
  today: string;
}): ReactElement | null {
  const [task, setTask] = useState<Task | null>(null);
  const open = today <= dateOnly(formation.semester.endDate);
  const tasks = [...tasksOf(row, { formation, today }), ...(open ? recordsOf(row) : [])];
  return (
    <>
      {tasks.length > 0 && (
        <ActionMenu>
          {(close) =>
            tasks.map((item) => (
              <MenuAction
                key={item}
                destructive={item === "decline"}
                onClick={() => {
                  close();
                  setTask(item);
                }}
              >
                {LABELS[item]}
              </MenuAction>
            ))
          }
        </ActionMenu>
      )}
      {task && (
        <TaskForm formation={formation} onClose={() => setTask(null)} row={row} task={task} />
      )}
    </>
  );
}

/**
 * What is done now and then with someone's place: the date, and going back on a publication.
 * The exit of who already studies here belongs to the enrollment.
 */
export function PersonMenu({
  person,
  formation,
  today,
}: {
  person: Person;
  formation: OrganizationBoard | undefined;
  today: string | undefined;
}): ReactElement {
  const row = formation?.placements.find((item) => item.id === person.id);
  return (
    <>
      {person.publishedAt && <Badge className="lz-arrive">{copyPt.renewalEntryPublished}</Badge>}
      {row && formation && today && <Tasks formation={formation} row={row} today={today} />}
      {person.exitFlow === "enrollment" && person.publishedAt && (
        <Button
          nativeButton={false}
          render={<Link href={`/alunos/${person.studentId}`} />}
          size="sm"
          variant="secondary"
        >
          {copyPt.renewalExitInEnrollment}
        </Button>
      )}
    </>
  );
}
