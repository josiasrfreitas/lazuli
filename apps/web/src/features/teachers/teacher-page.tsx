"use client";
import copyPt from "../../i18n/pt";
import type { RouterOutputs } from "@lazuli/api";
import { TeacherSections } from "./teacher-sections";
import { type Dispatch, type SetStateAction, type ReactElement, lazy, useState } from "react";
import { type ClientError, trpc } from "~/lib/trpc";
import { useSearchParams } from "next/navigation";
import { ToastAlert, Button } from "@lazuli/ui";
import { TeacherDialogBoundary } from "./teacher-dialog-boundary";

const TeacherDialog = lazy(async () => {
  const { TeacherDialog } = await import("./teacher-dialog");
  return { default: TeacherDialog };
});
const DepartureDialog = lazy(async () => {
  const { DepartureDialog } = await import("./departure-dialog");
  return { default: DepartureDialog };
});

export function TeacherPage({ id }: TeacherPageInput): ReactElement {
  const params = useSearchParams();
  const teacher = trpc.teachers.profile.useQuery({ id }, { retry: false });
  const [editing, setEditing] = useState(false);
  const [departing, setDeparting] = useState(false);
  const detail = teacher.error?.data?.code === "NOT_FOUND" ? undefined : teacher.data;
  const back = `/professores/${id}?${params.toString()}`;
  return (
    <div
      data-page-scroll="internal"
      className="flex h-full min-h-0 w-full flex-col gap-5 py-4 ps-4 sm:py-6 sm:ps-6"
    >
      {teacher.isError && !detail && (
        <TeacherLoadError
          teacherError={teacher.error}
          teacherRefetch={() => void teacher.refetch()}
        />
      )}
      {(!teacher.isError || detail) && (
        <TeacherDetails
          detail={detail}
          setEditing={setEditing}
          setDeparting={setDeparting}
          id={id}
          back={back}
          editing={editing}
          departing={departing}
        />
      )}
    </div>
  );
}

type TeacherLoadErrorProps = {
  teacherError: ClientError | null;
  teacherRefetch: () => void;
};
function TeacherLoadError(props: TeacherLoadErrorProps): ReactElement {
  return (
    <ToastAlert variant="destructive">
      <p>{props.teacherError?.message}</p>
      <Button
        size="compact-responsive"
        variant="secondary"
        onClick={() => void props.teacherRefetch()}
      >
        {copyPt.tryAgain2}
      </Button>
    </ToastAlert>
  );
}

type TeacherPageInput = { id: string };

type TeacherDetailsProps = {
  detail?: RouterOutputs["teachers"]["profile"] | undefined;
  setEditing: Dispatch<SetStateAction<boolean>>;
  setDeparting: Dispatch<SetStateAction<boolean>>;
  id: string;
  back: string;
  editing: boolean;
  departing: boolean;
};
function TeacherDetails(props: TeacherDetailsProps): ReactElement {
  return (
    <>
      <TeacherSections
        key={props.id}
        id={props.id}
        teacher={props.detail}
        onEdit={() => props.setEditing(true)}
        onDepart={() => props.setDeparting(true)}
        back={props.back}
      />
      {props.editing && props.detail && (
        <TeacherDialogBoundary title={copyPt.editDetails} onClose={() => props.setEditing(false)}>
          <TeacherDialog teacher={props.detail} onClose={() => props.setEditing(false)} />
        </TeacherDialogBoundary>
      )}
      {props.departing && props.detail && (
        <TeacherDialogBoundary
          title={copyPt.endPerformance}
          onClose={() => props.setDeparting(false)}
        >
          <DepartureDialog teacher={props.detail} onClose={() => props.setDeparting(false)} />
        </TeacherDialogBoundary>
      )}
    </>
  );
}
