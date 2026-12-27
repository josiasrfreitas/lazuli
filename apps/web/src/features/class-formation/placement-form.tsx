"use client";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import type { ComponentProps, JSX as ReactJSX } from "react";
import { FormationProgress } from "~/features/class-formation/progress";
import { trpc } from "~/lib/trpc";
import { RecordState } from "~/features/class-records/shared";
import { TaskDialog } from "~/features/shared/task-form";
import type { Placement, OrganizationBoard } from "~/features/class-formation/shared";
import { PlacementFields } from "./placement-fields";

export function PlacementForm({
  studentId,
  row,
  board,
  initialPlanId,
  originEnrollmentId,
  onClose,
  onFeedback,
}: {
  studentId: string;
  row?: Placement;
  board: OrganizationBoard;
  initialPlanId?: string;
  /** Opens with this enrollment as the origin. */
  originEnrollmentId?: string;
  onClose: () => void;
  onFeedback: (message: string) => void;
}): ReactJSX.Element {
  const query = trpc.semesterOrganization.student.useQuery({
    studentId,
    semesterId: board.semester.id,
  });
  const options = trpc.classes.formOptions.useQuery();
  return query.data && options.data ? (
    <PlacementFields
      data={query.data}
      row={row}
      board={board}
      initialPlanId={initialPlanId}
      originEnrollmentId={originEnrollmentId}
      onClose={onClose}
      onFeedback={onFeedback}
    />
  ) : (
    <PlacementLoading
      row={row}
      board={board}
      onClose={onClose}
      pending={query.isPending || options.isPending}
      error={query.error ?? options.error}
      retry={() => {
        void query.refetch();
        void options.refetch();
      }}
    />
  );
}

/** The form while its data arrives, already with its way out. */
export function PlacementLoading({
  row,
  board,
  onClose,
  pending,
  error = null,
  retry = () => {},
}: {
  row?: Placement | undefined;
  /** Absent while the classes themselves are loading. */
  board?: OrganizationBoard;
  onClose: () => void;
  pending: boolean;
  error?: ComponentProps<typeof RecordState>["error"];
  retry?: () => void;
}): ReactJSX.Element {
  return (
    <TaskDialog
      compactHeader
      actionSize="sm"
      title={copyPt.chooseDestinationClass}
      description={
        board
          ? formatMessage(
              copyPt.formatSemester2,
              row?.studentName ?? copyPt.student,
              board.semester.name,
            )
          : copyPt.student
      }
      bodyLayout="placement"
      submitDisabled
      formId="placement-loading"
      firstField=""
      submitLabel="Salvar proposta"
      pending={false}
      onClose={onClose}
    >
      {pending ? (
        <FormationProgress label={copyPt.searchingStudentData} />
      ) : (
        <RecordState pending={false} error={error} retry={retry} />
      )}
    </TaskDialog>
  );
}
