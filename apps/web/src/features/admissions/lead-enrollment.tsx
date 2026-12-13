"use client";
import copyPt from "../../i18n/pt";
import type { JSX as ReactJSX } from "react";
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowUpRight, UserRoundPlus } from "lucide-react";
import { Button } from "@lazuli/ui";
import { NewStudentDialog } from "~/features/students/new-student/new-student-dialog";
import type { Candidate } from "./labels";
import { useIntakeAvailable } from "~/features/students/new-student/intake-access";

export function LeadEnrollment({ candidate }: { candidate: Candidate }): ReactJSX.Element {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const intake = useIntakeAvailable();
  const waitingForPlacement = candidate.englishExperience === "SOME" && !candidate.stageId;
  return (
    <>
      {candidate.studentId ? (
        <Button
          size="compact-responsive"
          nativeButton={false}
          render={<Link href={`/alunos/${candidate.studentId}`} />}
        >
          <ArrowUpRight />
          {copyPt.openStudent}
        </Button>
      ) : (
        candidate.status === "WAITING" &&
        (waitingForPlacement || !intake ? (
          <p className="text-caption text-muted-foreground">
            {waitingForPlacement
              ? copyPt.completeThePlacementTestToCreateTheStudent
              : copyPt.creatingTheStudentIsLeftToWhoeverHandlesContracts}
          </p>
        ) : (
          <Button size="compact-responsive" onClick={() => setOpen(true)}>
            <UserRoundPlus />
            {copyPt.createStudent}
          </Button>
        ))
      )}
      {intake && (
        <NewStudentDialog
          open={open}
          initialCandidateId={candidate.id}
          onOpenChange={setOpen}
          onCreated={(id) => router.push(`/alunos/${id}`)}
        />
      )}
    </>
  );
}
