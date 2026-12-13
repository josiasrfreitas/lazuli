"use client";
import copyPt from "../../i18n/pt";
import { useEffect, type ReactElement } from "react";
import { ClipboardCheck, X } from "lucide-react";
import { Alert, Button } from "@lazuli/ui";
import { NarrativeField } from "~/features/shared/task-form";
import type { ClassRecord } from "./shared";
import { useRecordEditor, type RecordEditor } from "./editor-model";
import { RecordRoster, RecordContent } from "./editor-fields";
import { RecordReview } from "./editor-review";
export function ClassRecordEditor({
  data,
  onClose,
  declarations,
  externalSubmit = false,
  onStateChange,
}: {
  data: ClassRecord;
  onClose: () => void;
  declarations?: ClassRecord["declarations"];
  externalSubmit?: boolean;
  onStateChange?: (state: { dirty: boolean; pending: boolean }) => void;
}): ReactElement {
  const editor = useRecordEditor(declarations ? { ...data, declarations } : data, onClose);
  useEffect(() => {
    onStateChange?.({ dirty: editor.dirty, pending: editor.save.isPending });
  }, [editor.dirty, editor.save.isPending, onStateChange]);
  return (
    <>
      <form
        id="class-record-editor"
        className="grid min-w-0 gap-4"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          editor.prepare();
        }}
      >
        <EditorNotice editor={editor} />
        {editor.newDeclarationCount > 0 && (
          <Alert>
            {editor.newDeclarationCount} {copyPt.checkTheNamesAboveAndReviewAttendance}
            <Button type="button" variant="secondary" onClick={editor.reviewDeclarations}>
              {copyPt.iCheckedTheNewStatements}
            </Button>
          </Alert>
        )}
        <div className="grid min-w-0 items-start gap-4 lg:grid-cols-5">
          <RecordRoster editor={editor} declarations={declarations} />
          <RecordContent editor={editor} />
        </div>
        <EditorNotes editor={editor} />
        <EditorActions editor={editor} onClose={onClose} externalSubmit={externalSubmit} />
      </form>
      <RecordReview editor={editor} />
    </>
  );
}
function EditorNotice({ editor: { opened } }: { editor: RecordEditor }): ReactElement | null {
  if (opened.attendanceReadOnly)
    return (
      <Alert>
        {copyPt.completeReportWhileAttendanceConfirmedChangesDaysResponsibilityAdministration}
      </Alert>
    );
  if (opened.attendanceOnly)
    return <Alert>{copyPt.attendanceHasAlreadyBeenConfirmedCheckWhatWasDone}</Alert>;
  if (opened.version) return null;
  return <Alert>{copyPt.manualAttendanceStartsStudentsPresentReviewNothingSavedYet}</Alert>;
}
function EditorNotes({ editor }: { editor: RecordEditor }): ReactElement {
  return (
    <div className="grid max-w-3xl gap-4">
      <NarrativeField
        name="note"
        label={
          editor.present === 0
            ? copyPt.lessonObservationMandatory
            : copyPt.lessonObservationOptional
        }
        placeholder={copyPt.eGWeAgreedResumeOralTherapyNextMeeting}
        value={editor.note}
        onChange={(value) => {
          editor.setNote(value);
          editor.clearError("note");
        }}
        error={editor.errors.note}
        rows={2}
      />
      {editor.needsReason && (
        <NarrativeField
          name="reason"
          label={copyPt.reasonForCorrection}
          placeholder={copyPt.eGCorrectingAttendanceAfterConferenceTeacher}
          value={editor.reason}
          onChange={(value) => {
            editor.setReason(value);
            editor.clearError("reason");
          }}
          error={editor.errors.reason}
        />
      )}
    </div>
  );
}
function EditorActions({
  editor: { opened },
  onClose,
  externalSubmit,
}: {
  editor: RecordEditor;
  onClose: () => void;
  externalSubmit: boolean;
}): ReactElement {
  return (
    <div className="flex flex-wrap items-center justify-between gap-4 border-t border-border pt-4">
      <p className="text-caption text-muted-foreground">
        {opened.version
          ? copyPt.checkTheChangesBeforeSavingTheFix
          : copyPt.checkAttendanceAndContentBeforeConfirmingTheDownload}
      </p>
      {!externalSubmit && (
        <div className="flex flex-wrap items-center gap-2">
          {opened.version > 0 && (
            <Button variant="secondary" type="button" onClick={onClose}>
              <X aria-hidden />
              {copyPt.cancelCorrection}
            </Button>
          )}
          <Button type="submit">
            <ClipboardCheck aria-hidden />
            {opened.version ? copyPt.checkCorrection : copyPt.checkAndDischarge}
          </Button>
        </div>
      )}
    </div>
  );
}
