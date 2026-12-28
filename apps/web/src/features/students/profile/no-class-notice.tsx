"use client";
import copyPt from "../../../i18n/pt";
import type { ReactElement } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { Alert, Button } from "@lazuli/ui";
import { chooseClassHref, firstClassHref } from "../../continuity/class-links";
import { useIntakeAvailable } from "../new-student/intake-access";
import { useStudentPedagogy } from "./logic";

/** Where to place a student who has neither a current class nor one about to start. */
export function classDestination({
  studentId,
  intake,
  enrollments,
  today,
}: {
  studentId: string;
  intake: boolean;
  enrollments: readonly { current: boolean; entryDate: string }[];
  today: string;
}): string | null {
  if (enrollments.some((row) => row.current || row.entryDate > today)) return null;
  // The first class has its own step on the profile; anyone else joins from the enrollment.
  if (!intake) return "/turmas";
  return enrollments.length === 0 ? firstClassHref(studentId) : chooseClassHref(studentId);
}

/** An active student may have no class: say so and take staff to where the class is chosen. */
export function NoClassNotice({
  studentId,
  unsaved,
  pending,
  onSave,
  onLeave,
}: {
  studentId: string;
  unsaved: boolean;
  pending: boolean;
  onSave: (saved: () => void) => void;
  onLeave: () => void;
}): ReactElement | null {
  const router = useRouter();
  const intake = useIntakeAvailable();
  const pedagogy = useStudentPedagogy(studentId).data;
  const destination = pedagogy && classDestination({ studentId, intake, ...pedagogy });
  if (!destination) return null;
  const choose = (): void => router.push(destination);
  return (
    <Alert variant="warning">
      <p>{copyPt.activeStudentWithoutClass}</p>
      <Button
        type="button"
        size="sm"
        variant="link"
        disabled={pending}
        onClick={() => {
          if (unsaved) onSave(choose);
          else {
            onLeave();
            choose();
          }
        }}
      >
        {unsaved ? copyPt.saveAndChooseClass : copyPt.chooseStudentClass}
        <ArrowRight aria-hidden="true" />
      </Button>
    </Alert>
  );
}
