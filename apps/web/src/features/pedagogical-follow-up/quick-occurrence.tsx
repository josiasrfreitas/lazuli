"use client";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { useState, type FormEvent, type ReactNode } from "react";
import { Check, NotebookPen, X } from "lucide-react";
import { Button, Field, Label, SegmentedControl, SegmentedControlItem } from "@lazuli/ui";
import { occurrenceCreateSchema } from "@lazuli/validators";
import { TextControl } from "~/features/classes/form-controls";
import { NarrativeField, TaskDialog, useValidation } from "~/features/shared/task-form";
import { trpc } from "~/lib/trpc";
import { OccurrenceForm } from "./occurrence-form";
import styles from "./quick-occurrence.module.css";

export type QuickOccurrenceStudent = { id: string; name: string };
export type QuickOccurrenceLesson = { classSessionId: string; label: string };
type QuickOccurrenceProps = {
  student: QuickOccurrenceStudent;
  lesson?: QuickOccurrenceLesson;
  roster?: QuickOccurrenceStudent[];
  onRecorded?: () => void;
};

/** Short labels keep the six contexts on two rows of a phone. */
export const QUICK_CATEGORIES = [
  ["LEARNING", copyPt.learning],
  ["PARTICIPATION", copyPt.participation2],
  ["BEHAVIOR", copyPt.socialSkills],
  ["HOMEWORK", copyPt.homeActivity],
  ["MATERIAL", "Material"],
  ["OTHER", copyPt.other],
] as const;
type Category = (typeof QUICK_CATEGORIES)[number][0];

/**
 * Records an occurrence from wherever the student is on screen. With a lesson the teacher skips
 * the lesson step entirely and may add classmates involved in the same episode.
 */
export function QuickOccurrenceButton(props: QuickOccurrenceProps): ReactNode {
  const [open, setOpen] = useState(false);
  const close = (): void => setOpen(false);
  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="icon-lg"
        aria-label={formatMessage(copyPt.formatRecordIncidentFor, props.student.name)}
        title={copyPt.logIncident}
        onClick={() => setOpen(true)}
      >
        <NotebookPen aria-hidden="true" className="size-5" />
      </Button>
      {open &&
        (props.lesson ? (
          <QuickOccurrenceDialog {...props} lesson={props.lesson} onClose={close} />
        ) : (
          <OccurrenceForm
            student={props.student}
            onClose={close}
            onCreated={() => props.onRecorded?.()}
          />
        ))}
    </>
  );
}

type Values = { category: Category; title: string; account: string; initialResponse: string };
const EMPTY: Values = { category: "LEARNING", title: "", account: "", initialResponse: "" };

type QuickOccurrenceDialogProps = QuickOccurrenceProps & {
  lesson: QuickOccurrenceLesson;
  onClose: () => void;
};

export function QuickOccurrenceDialog(props: QuickOccurrenceDialogProps): ReactNode {
  const { student, lesson, roster = [], onRecorded, onClose } = props;
  const [values, setValues] = useState<Values>(EMPTY);
  const [selected, setSelected] = useState<string[]>([student.id]);
  const validation = useValidation();
  const save = useQuickSave({ onClose, onRecorded });
  const classmates = roster.filter((row) => row.id !== student.id);
  const people = [student, ...classmates];
  function change(name: keyof Values, value: string): void {
    setValues((current) => ({ ...current, [name]: value }));
    validation.clear(name);
    save.reset();
  }
  function toggle(id: string): void {
    setSelected((current) =>
      current.includes(id) ? current.filter((row) => row !== id) : [...current, id],
    );
    validation.clear("studentId");
  }
  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    // The dialog is portaled, but React bubbles its submit to any form around the trigger
    // (the attendance roster); this submission belongs to the occurrence only.
    event.stopPropagation();
    if (save.isPending) return;
    const parsed = validation.validate(occurrenceCreateSchema, {
      ...values,
      studentId: selected[0] ?? "",
      classSessionId: lesson.classSessionId,
    });
    if (!parsed) return;
    save.mutate({
      classSessionId: lesson.classSessionId,
      studentIds: selected,
      category: parsed.category,
      title: parsed.title,
      account: parsed.account,
      initialResponse: parsed.initialResponse ?? "",
    });
  }
  const count = selected.length;
  return (
    <TaskDialog
      title={copyPt.logIncident}
      description={lesson.label}
      onClose={onClose}
      pending={save.isPending}
      firstField="title"
      formId="quick-occurrence"
      submitLabel={
        count > 1 ? formatMessage(copyPt.formatRecordForStudents, count) : copyPt.logIncident
      }
      pendingLabel="Registrando"
      submitDisabled={count === 0}
      submitIcon={<Check aria-hidden="true" className="size-4" />}
      cancelIcon={<X aria-hidden="true" className="size-4" />}
      bodyRef={validation.body}
      error={save.error?.message}
    >
      <form id="quick-occurrence" noValidate onSubmit={submit} className={styles.form}>
        <fieldset disabled={save.isPending} className={styles.fields}>
          <legend className="sr-only">{copyPt.lessonIncident}</legend>
          <StudentChips
            people={people}
            selected={selected}
            toggle={toggle}
            error={count === 0 ? copyPt.selectAtLeastOneStudent : undefined}
          />
          <OccurrenceFields values={values} errors={validation.errors} change={change} />
        </fieldset>
      </form>
    </TaskDialog>
  );
}

function OccurrenceFields({
  values,
  errors,
  change,
}: {
  values: Values;
  errors: ReturnType<typeof useValidation>["errors"];
  change: (name: keyof Values, value: string) => void;
}): ReactNode {
  return (
    <>
      <Field>
        <Label id="quick-occurrence-category">{copyPt.context}</Label>
        <SegmentedControl
          aria-labelledby="quick-occurrence-category"
          value={values.category}
          onValueChange={(value) => value && change("category", value)}
          wrap
        >
          {QUICK_CATEGORIES.map(([value, label]) => (
            <SegmentedControlItem key={value} value={value}>
              {label}
            </SegmentedControlItem>
          ))}
        </SegmentedControl>
      </Field>
      <TextControl
        name="title"
        label={copyPt.title}
        value={values.title}
        onChange={(value) => change("title", value)}
        placeholder={copyPt.exampleIDidntBringTheBook}
        error={errors.title}
      />
      <NarrativeField
        name="account"
        label={copyPt.whatHappened2}
        value={values.account}
        onChange={(value) => change("account", value)}
        placeholder={copyPt.theFactsObservedInAFewLines}
        error={errors.account}
        rows={4}
      />
      <NarrativeField
        name="initialResponse"
        label={copyPt.immediateActionOptional}
        value={values.initialResponse}
        onChange={(value) => change("initialResponse", value)}
        placeholder={copyPt.iveArrangedBringYouNextLesson}
        error={errors.initialResponse}
        rows={2}
      />
    </>
  );
}

function StudentChips({
  people,
  selected,
  toggle,
  error,
}: {
  people: QuickOccurrenceStudent[];
  selected: string[];
  toggle: (id: string) => void;
  error: string | undefined;
}): ReactNode {
  if (people.length === 1)
    return (
      <p className={styles.single}>
        <span className={styles.singleLabel}>{copyPt.student}</span>
        <strong>{people[0]?.name}</strong>
      </p>
    );
  return (
    <fieldset className={styles.people}>
      <legend className={styles.peopleLegend}>
        {copyPt.studentsInvolved} <span>{copyPt.bulletTouchToIncludeColleagues}</span>
      </legend>
      <div className={styles.chips}>
        {people.map((row) => {
          const pressed = selected.includes(row.id);
          return (
            <button
              key={row.id}
              type="button"
              className={styles.chip}
              aria-pressed={pressed}
              onClick={() => toggle(row.id)}
            >
              {pressed && <Check aria-hidden="true" className="size-3.5" />}
              {row.name}
            </button>
          );
        })}
      </div>
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
    </fieldset>
  );
}

type QuickInput = {
  classSessionId: string;
  studentIds: string[];
  category: Category;
  title: string;
  account: string;
  initialResponse: string;
};
function useQuickSave({
  onClose,
  onRecorded,
}: {
  onClose: () => void;
  onRecorded?: (() => void) | undefined;
}): {
  isPending: boolean;
  error: { message: string } | null;
  mutate: (input: QuickInput) => void;
  reset: () => void;
} {
  const utils = trpc.useUtils();
  const save = trpc.occurrences.createForStudents.useMutation({
    onSuccess: async () => {
      await Promise.all([utils.occurrences.invalidate(), utils.dashboard.invalidate()]);
      onClose();
      onRecorded?.();
    },
  });
  return save;
}
