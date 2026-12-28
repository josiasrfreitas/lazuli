"use client";

import { useState, type ReactElement } from "react";

import Link from "next/link";

import { Button } from "@lazuli/ui";

import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { PlacementForm } from "~/features/class-formation/placement-form";
import { useOrganizationRefresh } from "~/features/class-formation/shared";
import { CloseMembershipDialog } from "~/features/classes/close-dialog";
import { say } from "./commands";
import type { OrganizationBoard, Placement } from "./formation";

/**
 * The enrollment that would refuse the publication, with the two ways out: it is where the student
 * comes from, or it is over. Records brought from other systems sometimes have it wrong.
 */
export function ConflictNotice({
  row,
  formation,
}: {
  row: Placement;
  formation: OrganizationBoard;
}): ReactElement | null {
  const [task, setTask] = useState<"origin" | "close" | null>(null);
  const refresh = useOrganizationRefresh();
  const { conflict } = row;
  if (!conflict) return null;
  return (
    <section className="lz-arrive grid content-start gap-3 rounded-lg bg-card p-4">
      <h2 className="text-h3 font-semibold">{copyPt.renewalConflict}</h2>
      <p className="text-control">
        <Button
          className="min-h-0"
          nativeButton={false}
          render={<Link href={`/turmas/${conflict.classId}`} />}
          size="inline"
          variant="link"
        >
          {conflict.className}
        </Button>{" "}
        {formatMessage(copyPt.formatRenewalConflict, conflict.semesterName)}
      </p>
      <p className="text-caption text-muted-foreground">{copyPt.renewalConflictAdvice}</p>
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => setTask("origin")} size="sm" variant="secondary">
          {copyPt.renewalUseAsOrigin}
        </Button>
        <Button onClick={() => setTask("close")} size="sm" variant="secondary">
          {copyPt.closeEnrollment}
        </Button>
      </div>
      {task === "origin" && (
        <PlacementForm
          board={formation}
          onClose={() => setTask(null)}
          onFeedback={say}
          originEnrollmentId={conflict.enrollmentId}
          row={row}
          studentId={row.studentId}
        />
      )}
      <CloseMembershipDialog
        classId={conflict.classId}
        initialReason="DROPPED"
        enrollment={
          task === "close" ? { id: conflict.enrollmentId, studentName: row.studentName } : null
        }
        onOpenChange={(open) => {
          if (open) return;
          setTask(null);
          void refresh();
        }}
      />
    </section>
  );
}
