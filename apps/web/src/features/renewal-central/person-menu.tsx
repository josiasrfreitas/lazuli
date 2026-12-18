"use client";

import { useState, type ReactElement } from "react";

import Link from "next/link";

import { Badge, Button, toastManager } from "@lazuli/ui";

import copyPt from "../../i18n/pt";
import { MovementForm } from "~/features/class-formation/movement-dialog";
import { PlacementDateDialog } from "~/features/class-formation/placement-date-dialog";
import { ReasonDialog } from "~/features/class-formation/reason-dialog";
import { dateOnly } from "~/features/class-formation/shared";
import { mayWithdraw, type OrganizationBoard, type Placement } from "./formation";
import type { Person } from "./model";
import { ActionMenu, MenuAction } from "./room-menu";

type Task = "date" | "move" | "withdraw" | "decline";

/** What the server accepts for this person now. It still decides. */
export function tasksOf(
  row: Placement,
  { formation, today }: { formation: OrganizationBoard; today: string },
): Task[] {
  if (row.declinedAt || today > dateOnly(formation.semester.endDate)) return [];
  if (!row.publishedAt) return row.stageId ? ["date"] : [];
  const scheduled = mayWithdraw(row, { formation, today });
  const studying =
    row.enrollmentId !== null && row.entryStatus !== "SCHEDULED" && row.entryStatus !== "CANCELLED";
  const started = today >= dateOnly(formation.semester.startDate);
  return [
    ...(scheduled || studying ? (["move"] as const) : []),
    ...(scheduled ? (["withdraw"] as const) : []),
    ...(scheduled && !started ? (["decline"] as const) : []),
  ];
}

const LABELS: Record<Task, string> = {
  date: copyPt.renewalChangeEntryDate,
  move: copyPt.renewalChangePublished,
  withdraw: copyPt.undoPublication,
  decline: copyPt.renewalWillNotContinue,
};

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
        onFeedback={() =>
          toastManager.add({ title: copyPt.renewalDateChanged, type: "job-success" })
        }
        row={row}
      />
    );
  if (task === "withdraw")
    return <ReasonDialog action="withdraw" board={formation} onClose={onClose} row={row} />;
  return (
    <MovementForm board={formation} decline={task === "decline"} onClose={onClose} rows={[row]} />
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
}): ReactElement | null {
  const [task, setTask] = useState<Task | null>(null);
  const row = formation?.placements.find((item) => item.id === person.id);
  const tasks = row && formation && today ? tasksOf(row, { formation, today }) : [];
  return (
    <>
      {person.publishedAt && <Badge className="lz-arrive">{copyPt.published}</Badge>}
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
      {task && row && formation && (
        <TaskForm formation={formation} onClose={() => setTask(null)} row={row} task={task} />
      )}
    </>
  );
}
