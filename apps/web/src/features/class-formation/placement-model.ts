"use client";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { useState, type Dispatch, type FormEvent, type SetStateAction } from "react";
import { compatible } from "~/features/class-formation/model";
import { semesterPlacementSchema } from "@lazuli/validators";
import { trpc } from "~/lib/trpc";
import { formatDateOnlyBR, toDateOnlySaoPaulo } from "~/lib/format";
import { maskDateBR, parseDateBR } from "~/lib/masks";
import { useValidation } from "~/features/shared/task-form";
import {
  dateOnly,
  modes,
  useOrganizationRefresh,
  type Placement,
  type OrganizationBoard,
  type StudentContext,
} from "~/features/class-formation/shared";

type Progress = StudentContext["progress"][number];
type Mode = keyof typeof modes;
export type PlacementProps = {
  data: StudentContext;
  row?: Placement | undefined;
  board: OrganizationBoard;
  initialPlanId?: string | undefined;
  originEnrollmentId?: string | undefined;
  onClose: () => void;
  onFeedback: (message: string) => void;
};
type PlacementDraft = {
  sourceId: string;
  setSourceId: Dispatch<SetStateAction<string>>;
  mode: Mode;
  setMode: Dispatch<SetStateAction<Mode>>;
  stageId: string;
  setStageId: Dispatch<SetStateAction<string>>;
  planId: string;
  setPlanId: Dispatch<SetStateAction<string>>;
  effectiveDate: string;
  setEffectiveDate: Dispatch<SetStateAction<string>>;
  notes: string;
  setNotes: Dispatch<SetStateAction<string>>;
};
export type PlacementModel = Pick<
  PlacementDraft,
  "sourceId" | "mode" | "stageId" | "planId" | "effectiveDate" | "notes"
> & {
  source: Progress | undefined;
  /** An open enrollment that would refuse this entry when it is published. */
  conflict: Progress | undefined;
  regularRollover: boolean;
  individualStage: boolean;
  validation: ReturnType<typeof useValidation>;
  pending: boolean;
  error: string | undefined;
  submit: (event: FormEvent<HTMLFormElement>) => void;
  changeSource: (value: string) => void;
  changeMode: (value: Mode) => void;
  changePlan: (value: string) => void;
  changeStage: (value: string) => void;
  changeDate: (value: string) => void;
  changeNotes: (value: string) => void;
};
type PlacementChanges = Pick<
  PlacementModel,
  "changeSource" | "changeMode" | "changePlan" | "changeStage" | "changeDate" | "changeNotes"
>;

export function usePlacementModel(props: PlacementProps): PlacementModel {
  const { data, row, board, onClose } = props;
  const draft = usePlacementDraft(props);
  const validation = useValidation();
  const refresh = useOrganizationRefresh();
  const mutation = trpc.semesterOrganization.savePlacement.useMutation({
    onSuccess: async (_result, input) => {
      await refresh();
      const destination = board.plans.find((plan) => plan.id === input.planId);
      const starts = formatDateOnlyBR(input.effectiveDate ?? dateOnly(board.semester.startDate));
      props.onFeedback(
        destination
          ? formatMessage(
              copyPt.formatProposalSavedForStarting,
              data.student.fullName,
              destination.className ?? destination.name,
              starts,
            )
          : formatMessage(
              copyPt.formatProposalSavedIsWaitingForADestinationClass,
              data.student.fullName,
            ),
      );
      onClose();
    },
  });
  const changes = placementChanges({ data, board, draft, validation });
  const source = data.progress.find((item) => item.id === draft.sourceId);
  const plan = board.plans.find((item) => item.id === draft.planId);
  const regularDestination = plan !== undefined && plan.scheduleType !== "PERSONALIZED";
  const stageId = regularDestination ? (plan.sharedStageId ?? "pending") : draft.stageId;
  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const values = validation.validate(
      semesterPlacementSchema,
      placementInput({ data, row, board, draft: { ...draft, stageId } }),
    );
    if (values && !mutation.isPending) mutation.mutate(values);
  };
  return {
    sourceId: draft.sourceId,
    mode: draft.mode,
    stageId,
    planId: draft.planId,
    effectiveDate: draft.effectiveDate,
    notes: draft.notes,
    source,
    conflict: openConflict(data.progress, { source, stageId, plan, on: draft.effectiveDate }),
    regularRollover: isRegularRollover(source, board),
    individualStage: !regularDestination && (Boolean(plan) || !isRegularRollover(source, board)),
    validation,
    pending: mutation.isPending,
    error: mutation.error?.message,
    submit,
    ...changes,
  };
}

function usePlacementDraft(props: PlacementProps): PlacementDraft {
  const initial = initialPlacement(props);
  const [sourceId, setSourceId] = useState(initial.sourceId);
  const [mode, setMode] = useState<Mode>(initial.mode);
  const [stageId, setStageId] = useState(initial.stageId);
  const [planId, setPlanId] = useState(initial.planId);
  const [effectiveDate, setEffectiveDate] = useState(initial.effectiveDate);
  const [notes, setNotes] = useState(initial.notes);
  return {
    sourceId,
    setSourceId,
    mode,
    setMode,
    stageId,
    setStageId,
    planId,
    setPlanId,
    effectiveDate,
    setEffectiveDate,
    notes,
    setNotes,
  };
}

function initialPlacement({
  data,
  row,
  board,
  initialPlanId,
  originEnrollmentId,
}: PlacementProps): Pick<
  PlacementDraft,
  "sourceId" | "mode" | "stageId" | "planId" | "effectiveDate" | "notes"
> {
  const origin = data.progress.find((item) => item.enrollmentId === originEnrollmentId);
  if (origin) return originPlacement(origin, { data, board, row, initialPlanId });
  const source =
    data.progress.find((item) => item.id === row?.sourceProgressId) ?? data.progress[0];
  const sourceId = initialSourceId(row, source);
  const storedMode = initialMode(row, source);
  const mode =
    storedMode === "CONTINUE" && isRegularRollover(source, board) ? "ADVANCE" : storedMode;
  const stageId =
    row?.stageId || mode === storedMode
      ? initialStageId({ data, row, source })
      : nextStageId({ next: mode, progress: source, data });
  const planId = initialDestination({ board, initialPlanId, row });
  const effectiveDate = initialEffectiveDate(row, board);
  const notes = row?.notes ?? "";
  return { sourceId, mode, stageId, planId, effectiveDate, notes };
}

/** The origin decides the step and the stage; the class and the day already chosen stay. */
function originPlacement(
  origin: Progress,
  {
    data,
    board,
    row,
    initialPlanId,
  }: Pick<PlacementProps, "data" | "board" | "row" | "initialPlanId">,
): ReturnType<typeof initialPlacement> {
  const mode = suggestedPlacementMode(origin, board);
  return {
    sourceId: origin.id,
    mode,
    stageId: nextStageId({ next: mode, progress: origin, data }),
    planId: initialDestination({ board, initialPlanId, row }),
    effectiveDate: initialEffectiveDate(row, board),
    notes: row?.notes ?? "",
  };
}

type OpenCourse = {
  enrollmentId: string;
  enrollment: { classId: string; actions: readonly { effectiveDate: Date }[] };
  stage: { track: { stages: readonly { id: string }[] } };
};

/** Same rule as the server: another open enrollment in this class or track, with no exit by then. */
export function openConflict<Course extends OpenCourse>(
  progress: readonly Course[],
  {
    source,
    stageId,
    plan,
    on,
  }: {
    source: Pick<OpenCourse, "enrollmentId"> | undefined;
    stageId: string;
    plan: Pick<OrganizationBoard["plans"][number], "classId"> | undefined;
    on: string;
  },
): Course | undefined {
  const entry = parseDateBR(on) ?? "";
  return progress.find(({ enrollmentId, enrollment, stage }) => {
    if (enrollmentId === source?.enrollmentId) return false;
    if (plan?.classId === enrollment.classId) return true;
    const leaving = enrollment.actions.some(
      ({ effectiveDate }) => dateOnly(effectiveDate) <= entry,
    );
    return !leaving && stage.track.stages.some(({ id }) => id === stageId);
  });
}

function initialDestination({
  board,
  initialPlanId,
  row,
}: Pick<PlacementProps, "board" | "initialPlanId" | "row">): string {
  const suggested = board.plans.find((plan) => plan.id === initialPlanId);
  if (suggested?.active && (!row || row.continuity !== "CHANGE" || compatible(row, suggested)))
    return suggested.id;
  if (row?.continuity === "CHANGE") return "pending";
  return row?.planId ?? "pending";
}

function isRegularRollover(source: Progress | undefined, board: OrganizationBoard): boolean {
  const sourceClass = source?.enrollment.class;
  return (
    sourceClass !== undefined &&
    sourceClass.scheduleType !== "PERSONALIZED" &&
    sourceClass.semesterId !== board.semester.id
  );
}

function initialSourceId(row: Placement | undefined, source: Progress | undefined): string {
  if (!row) return source?.id ?? "new";
  // An origin that is over is not among the open ones: they come in again.
  return source && source.id === row.sourceProgressId && !startsOver(row) ? source.id : "new";
}

function initialMode(row: Placement | undefined, source: Progress | undefined): Mode {
  if (!row) return source ? "CONTINUE" : "ENTRY";
  return initialSourceId(row, source) === "new" ? "ENTRY" : row.mode;
}

const startsOver = (row: Placement): boolean => row.classClosurePending && row.mode === "ENTRY";

function initialStageId({
  data,
  row,
  source,
}: {
  data: StudentContext;
  row: Placement | undefined;
  source: Progress | undefined;
}): string {
  if (row) return row.stageId ?? "pending";
  return source?.stageId ?? data.lead?.stageId ?? "pending";
}

function initialEffectiveDate(row: Placement | undefined, board: OrganizationBoard): string {
  const start = row?.effectiveDate
    ? dateOnly(row.effectiveDate)
    : dateOnly(board.semester.startDate);
  return formatDateOnlyBR([start, toDateOnlySaoPaulo(new Date())].toSorted().at(-1));
}

function placementInput({
  data,
  row,
  board,
  draft,
}: {
  data: StudentContext;
  row: Placement | undefined;
  board: OrganizationBoard;
  draft: PlacementDraft;
}): {
  id?: string;
  version: number;
  semesterId: string;
  studentId: string;
  planId: string | null;
  stageId: string | null;
  sourceProgressId: string | null;
  mode: Mode;
  effectiveDate: string;
  notes: string;
} {
  return {
    ...(row ? { id: row.id } : {}),
    version: row?.version ?? 0,
    semesterId: board.semester.id,
    studentId: data.student.id,
    planId: draft.planId === "pending" ? null : draft.planId,
    stageId: draft.stageId === "pending" ? null : draft.stageId,
    sourceProgressId: draft.sourceId === "new" ? null : draft.sourceId,
    mode: draft.mode,
    effectiveDate: parseDateBR(draft.effectiveDate) ?? "",
    notes: draft.notes,
  };
}

function placementChanges({
  data,
  board,
  draft,
  validation,
}: {
  data: StudentContext;
  board: OrganizationBoard;
  draft: PlacementDraft;
  validation: ReturnType<typeof useValidation>;
}): PlacementChanges {
  const setMode = (next: Mode, progress: Progress | undefined): void => {
    draft.setMode(next);
    draft.setStageId(nextStageId({ next, progress, data }));
    validation.clear("stageId");
    validation.clear("mode");
  };
  return {
    changeSource: (value) => {
      draft.setSourceId(value);
      const progress = data.progress.find((item) => item.id === value);
      const next = suggestedPlacementMode(progress, board);
      setMode(next, progress);
    },
    changeMode: (next) =>
      setMode(
        next,
        data.progress.find((item) => item.id === draft.sourceId),
      ),
    changePlan: (value) => {
      draft.setPlanId(value);
      const plan = board.plans.find((item) => item.id === value);
      if (plan?.sharedStageId) draft.setStageId(plan.sharedStageId);
      validation.clear("planId");
    },
    changeStage: (value) => {
      draft.setStageId(value);
      validation.clear("stageId");
    },
    changeDate: (value) => {
      draft.setEffectiveDate(maskDateBR(value));
      validation.clear("effectiveDate");
    },
    changeNotes: (value) => {
      draft.setNotes(value);
      validation.clear("notes");
    },
  };
}

function suggestedPlacementMode(progress: Progress | undefined, board: OrganizationBoard): Mode {
  if (progress === undefined) return "ENTRY";
  return isRegularRollover(progress, board) ? "ADVANCE" : "CONTINUE";
}

function nextStageId({
  next,
  progress,
  data,
}: {
  next: Mode;
  progress: Progress | undefined;
  data: StudentContext;
}): string {
  if (!progress) return data.lead?.stageId ?? "pending";
  if (next !== "ADVANCE") return progress.stageId;
  return (
    progress.stage.track.stages.find((item) => item.sequence === progress.stage.sequence + 1)?.id ??
    "pending"
  );
}
