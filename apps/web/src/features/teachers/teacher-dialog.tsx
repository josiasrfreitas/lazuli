"use client";
import copyPt from "../../i18n/pt";
import { FormDialogFooter } from "~/components/form-dialog-footer";
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ChangeEvent,
  type RefObject,
  type ReactElement,
} from "react";
import { SelectControl } from "../classes/form-controls";
import { ASSIGNABLE_ROLES, ROLE_LABELS, accessNeedsTeaching } from "./employee-labels";
import type { Employee } from "./teacher-form";
import {
  ToastAlert,
  Button,
  Dialog,
  DialogBackdrop,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogPortal,
  DialogTitle,
  Field,
  FieldError,
  FormSection,
  Input,
  Label,
  Switch,
} from "@lazuli/ui";
import { DiscardRegistrationDialog } from "~/features/shared/discard-registration-dialog";
import { maskPhoneBR } from "~/lib/masks";
import { PersonDocumentField } from "~/components/person-document-field";
import { TeacherEmploymentFields } from "./teacher-employment-fields";
import type { TeacherDraft } from "./teacher-form";
import { useTeacherForm } from "./teacher-form";

import { Camera, Paperclip, KeyRound } from "lucide-react";
import { useTeacherDocuments } from "./use-teacher-documents";
import { TeacherDocumentPanel } from "./teacher-document-panel";
import styles from "./teacher-form.module.css";
const PANEL_EXIT_DELAY_MS = 160;
type TeacherDocuments = ReturnType<typeof useTeacherDocuments>;
type Teacher = Employee;
export function TeacherDialog({
  teacher,
  onClose,
  employeeRecord,
}: TeacherDialogInput): ReactElement {
  const documents = useTeacherDocuments(teacher?.id);
  const { photoInput, photoError, changePhoto } = useTeacherPhotoInput(documents);
  const { attachments, panel, trigger, closeAttachments, toggleAttachments, panelVisible } =
    useAttachmentPanel(Boolean(employeeRecord));
  const { draft, errors, failure, body, first, pending, change, submit } = useTeacherForm({
    teacher,
    onClose,
    documentSessionId: documents.session?.id,
  });
  const busy = pending || documents.busy;
  const discard = useTeacherDiscard({ teacher, documents, busy, onDiscard: onClose });
  return (
    <Dialog open onOpenChange={discard.onOpenChange}>
      <DialogPortal>
        <DialogBackdrop />
        <DialogContent
          initialFocus={first}
          className="md:max-w-3xl data-[documents]:md:max-w-5xl"
          data-teacher-form-dialog
          data-documents={panelVisible || undefined}
        >
          <TeacherDialogHeader
            teacher={teacher}
            documents={documents}
            pending={busy}
            photoInput={photoInput}
            onPhotoChange={changePhoto}
            employeeRecord={Boolean(employeeRecord)}
            expanded={attachments}
            trigger={trigger}
            onToggleAttachments={toggleAttachments}
          />
          {photoError && <ToastAlert variant="destructive">{photoError}</ToastAlert>}
          <div className={styles.layout} data-documents={panelVisible}>
            <TeacherFormBody
              body={body}
              employeeDocuments={employeeRecord ? documents : undefined}
              panel={panel}
              submit={(event) => {
                if (documents.busy) event.preventDefault();
                else submit(event);
              }}
              first={first}
              draft={draft}
              errors={errors}
              change={change}
              existingTeacher={hasTeachingProfile(teacher)}
              pending={busy}
              failure={failure}
            />
            {panelVisible && (
              <RegistrationAttachments {...{ panel, attachments, documents, closeAttachments }} />
            )}
          </div>
          <FormDialogFooter
            form="teacher-form"
            pending={busy}
            onCancel={discard.request}
            label={teacher ? copyPt.saveChanges : copyPt.registerStaffMember}
          />
          {discard.asking && <DiscardRegistrationDialog {...discard.dialog} />}
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}

/** The shared rule decides whether to ask; with nothing real to lose it closes at once. */
function useTeacherDiscard({
  teacher,
  documents,
  busy,
  onDiscard,
}: {
  teacher: Teacher | undefined;
  documents: TeacherDocuments;
  busy: boolean;
  onDiscard: () => void;
}): {
  asking: boolean;
  request: () => void;
  onOpenChange: (open: boolean) => void;
  dialog: { significant: boolean; onKeep: () => void; onDiscard: () => void };
} {
  const [asking, setAsking] = useState(false);
  const request = (): void => setAsking(true);
  // Files of an existing record are already linked to it; those of a new one are lost.
  const significant = !teacher && documents.files.length > 0;
  return {
    asking,
    request,
    onOpenChange: (open) => {
      if (!open && !busy) request();
    },
    dialog: { significant, onKeep: () => setAsking(false), onDiscard },
  };
}

function hasTeachingProfile(teacher?: Teacher): boolean {
  return Boolean(teacher?.teacherProfile && !teacher.teacherProfile.deletedAt);
}

function useAttachmentPanel(inline: boolean): {
  attachments: boolean;
  panel: RefObject<HTMLDivElement | null>;
  trigger: RefObject<HTMLButtonElement | null>;
  closeAttachments: () => void;
  toggleAttachments: () => void;
  panelVisible: boolean;
} {
  const [attachments, setAttachments] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (attachments) panel.current?.focus();
  }, [attachments]);
  function closeAttachments(): void {
    setAttachments(false);
    trigger.current?.focus();
  }
  const panelVisible = useAttachmentPresence(attachments);

  function toggleAttachments(): void {
    if (inline) {
      panel.current?.focus({ preventScroll: true });
      panel.current?.scrollIntoView({ block: "start" });
      return;
    }
    if (attachments) closeAttachments();
    else setAttachments(true);
  }
  return { attachments, panel, trigger, closeAttachments, toggleAttachments, panelVisible };
}

type TeacherContactFieldsProps = {
  draft: TeacherDraft;
  errors: Record<string, string>;
  change: <Key extends keyof TeacherDraft>(key: Key, value: TeacherDraft[Key]) => void;
};
function TeacherContactFields(props: TeacherContactFieldsProps): ReactElement {
  return (
    <>
      <Field>
        <Label htmlFor="teacher-phone">{copyPt.phone}</Label>
        <Input
          id="teacher-phone"
          name="phone"
          type="tel"
          autoComplete="tel"
          placeholder="(00) 00000-0000"
          size="compact-responsive"
          value={props.draft.phone}
          invalid={Boolean(props.errors.phone)}
          onChange={(event) => props.change("phone", maskPhoneBR(event.target.value))}
        />
        {props.errors.phone && <FieldError match>{props.errors.phone}</FieldError>}
      </Field>
      <Field>
        <Label htmlFor="teacher-email">{copyPt.email}</Label>
        <Input
          id="teacher-email"
          name="email"
          type="email"
          placeholder={copyPt.nameExampleCom}
          autoComplete="off"
          size="compact-responsive"
          value={props.draft.email}
          invalid={Boolean(props.errors.email)}
          onChange={(event) => props.change("email", event.target.value)}
        />
        {props.errors.email && <FieldError match>{props.errors.email}</FieldError>}
      </Field>
    </>
  );
}

type TeacherIdentityFieldsProps = {
  first: RefObject<HTMLInputElement | null>;
  draft: TeacherDraft;
  errors: Record<string, string>;
  change: <Key extends keyof TeacherDraft>(key: Key, value: TeacherDraft[Key]) => void;
};
function TeacherIdentityFields(props: TeacherIdentityFieldsProps): ReactElement {
  return (
    <div className="grid gap-2">
      <div className={styles.personalRow}>
        <Field>
          <Label htmlFor="teacher-name">{copyPt.fullName}</Label>
          <Input
            ref={props.first}
            id="teacher-name"
            name="name"
            placeholder={copyPt.nameAndSurname}
            autoComplete="off"
            size="compact-responsive"
            value={props.draft.name}
            invalid={Boolean(props.errors.name)}
            onChange={(event) => props.change("name", event.target.value)}
          />
          {props.errors.name && <FieldError match>{props.errors.name}</FieldError>}
        </Field>
        <PersonDocumentField
          requiredCpf
          name="cpf"
          value={props.draft.cpf}
          error={props.errors.cpf}
          onChange={(document) => props.change("cpf", document.documentNumber)}
        />
      </div>
      <div className={styles.personalRow}>
        <TeacherContactFields draft={props.draft} errors={props.errors} change={props.change} />
      </div>
    </div>
  );
}

type TeacherFormBodyProps = {
  employeeDocuments: TeacherDocuments | undefined;
  panel: RefObject<HTMLDivElement | null>;
  body: RefObject<HTMLDivElement | null>;
  submit: (event: FormEvent<HTMLFormElement>) => void;
  first: RefObject<HTMLInputElement | null>;
  draft: TeacherDraft;
  errors: Record<string, string>;
  change: <Key extends keyof TeacherDraft>(key: Key, value: TeacherDraft[Key]) => void;
  existingTeacher: boolean;
  pending: boolean;
  failure: string | null;
};
function TeacherFormBody(props: TeacherFormBodyProps): ReactElement {
  return (
    <DialogBody ref={props.body} className="my-2">
      <form id="teacher-form" noValidate onSubmit={props.submit} className="grid gap-3">
        <TeacherIdentityFields
          first={props.first}
          draft={props.draft}
          errors={props.errors}
          change={props.change}
        />
        <TeacherEmploymentFields
          existingTeacher={props.existingTeacher}
          draft={props.draft}
          errors={props.errors}
          change={props.change}
        />
        <FormSection
          title={
            <span className="flex items-center gap-2">
              <KeyRound className="size-4" aria-hidden="true" />
              {copyPt.accessToTheSystem}
            </span>
          }
        >
          <div className={styles.personalRow}>
            {props.draft.role === "SYSTEM_ADMIN" ? (
              <p>{ROLE_LABELS.SYSTEM_ADMIN}</p>
            ) : (
              <SelectControl
                name="role"
                label={copyPt.accessPaper}
                value={props.draft.role}
                choices={ASSIGNABLE_ROLES.map((value) => ({ value, label: ROLE_LABELS[value] }))}
                onChange={(value) => props.change("role", value as TeacherDraft["role"])}
              />
            )}
            <div className="sm:self-end sm:pb-1">
              <Field className="flex items-center gap-3">
                <Switch
                  id="teacher-access"
                  name="isEnabled"
                  disabled={props.pending}
                  checked={props.draft.isEnabled}
                  onCheckedChange={(value) => props.change("isEnabled", value)}
                />
                <Label htmlFor="teacher-access">{copyPt.enableSystemAccess}</Label>
              </Field>
            </div>
          </div>
        </FormSection>
        {props.draft.isEnabled && !props.draft.teaches && accessNeedsTeaching(props.draft.role) && (
          <p className="text-caption">{copyPt.thisRoleStillDoesNotOfferAccessWithoutTeaching}</p>
        )}
        {props.failure && <ToastAlert variant="destructive">{props.failure}</ToastAlert>}
      </form>
      {props.employeeDocuments && (
        <div
          id="registration-attachments"
          ref={props.panel}
          tabIndex={-1}
          role="region"
          aria-label={copyPt.attachments}
          className={styles.inlineAttachments}
        >
          <TeacherDocumentPanel documents={props.employeeDocuments} />
        </div>
      )}
    </DialogBody>
  );
}

type TeacherDialogInput = {
  teacher?: Teacher;
  employeeRecord?: boolean;
  onClose: () => void;
};

function useAttachmentPresence(attachments: boolean): boolean {
  const [panelPresent, setPanelPresent] = useState(false);
  useEffect(() => {
    if (attachments) setPanelPresent(true);
    else {
      const timer = setTimeout(() => setPanelPresent(false), PANEL_EXIT_DELAY_MS);
      return () => clearTimeout(timer);
    }
  }, [attachments]);
  return attachments || panelPresent;
}
function useTeacherPhotoInput(documents: TeacherDocuments): {
  photoInput: RefObject<HTMLInputElement | null>;
  photoError: string;
  changePhoto: (event: ChangeEvent<HTMLInputElement>) => void;
} {
  const photoInput = useRef<HTMLInputElement>(null);
  const [photoError, setPhotoError] = useState("");
  const changePhoto = (event: ChangeEvent<HTMLInputElement>): void => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    documents.setBusy(true);
    setPhotoError("");
    void documents
      .send({ kind: "PHOTO", label: copyPt.registrationPhoto, file })
      .catch((error: Error) => {
        setPhotoError(error instanceof Error ? error.message : copyPt.couldNotUploadPhoto);
      })
      .finally(() => {
        documents.setBusy(false);
        input.value = "";
      });
  };
  return { photoInput, photoError, changePhoto };
}
type TeacherDialogHeaderProps = {
  employeeRecord: boolean;
  teacher: Teacher | undefined;
  documents: TeacherDocuments;
  pending: boolean;
  photoInput: RefObject<HTMLInputElement | null>;
  onPhotoChange: (event: ChangeEvent<HTMLInputElement>) => void;
  onToggleAttachments: () => void;
  expanded: boolean;
  trigger: RefObject<HTMLButtonElement | null>;
};
function TeacherDialogHeader({
  teacher,
  documents,
  pending,
  photoInput,
  onPhotoChange,
  employeeRecord,
  expanded,
  trigger,
  onToggleAttachments,
}: TeacherDialogHeaderProps): ReactElement {
  return (
    <div className={styles.header}>
      <TeacherPhotoControl
        documents={documents}
        pending={pending}
        photoInput={photoInput}
        onPhotoChange={onPhotoChange}
      />
      <DialogHeader className="min-w-0 flex-1">
        <DialogTitle>{teacher ? copyPt.editDetails : copyPt.newStaffMember}</DialogTitle>
        <DialogDescription>
          {teacher ? teacher.name : copyPt.toLinkExistingAccountUseHerWillBePreserved}
        </DialogDescription>
      </DialogHeader>
      <Button
        ref={trigger}
        aria-expanded={employeeRecord ? undefined : expanded}
        aria-controls={employeeRecord || expanded ? "registration-attachments" : undefined}
        variant="secondary"
        size="sm"
        disabled={pending}
        onClick={onToggleAttachments}
      >
        <Paperclip /> {copyPt.attachments}
        {documents.files.length > 0 ? ` (${documents.files.length})` : ""}
      </Button>
    </div>
  );
}
function TeacherPhotoControl({
  documents,
  pending,
  photoInput,
  onPhotoChange,
}: Pick<
  TeacherDialogHeaderProps,
  "documents" | "pending" | "photoInput" | "onPhotoChange"
>): ReactElement {
  const photo = documents.files.find((file) => file.kind === "PHOTO");
  return (
    <>
      <Button
        variant="secondary"
        size="icon-sm"
        className="size-14 shrink-0 rounded-full"
        aria-label={copyPt.sendPhotoOfTheRegistration}
        disabled={pending}
        onClick={() => photoInput.current?.click()}
      >
        {photo ? (
          <img
            className={styles.photo}
            src={`/api/teacher-files/${photo.id}`}
            alt={copyPt.registrationPhoto}
          />
        ) : (
          <Camera />
        )}
      </Button>
      <input
        ref={photoInput}
        type="file"
        accept="image/jpeg,image/png"
        className="hidden"
        onChange={onPhotoChange}
      />
    </>
  );
}

function RegistrationAttachments({
  panel,
  attachments,
  documents,
  closeAttachments,
}: {
  panel: RefObject<HTMLDivElement | null>;
  attachments: boolean;
  documents: ReturnType<typeof useTeacherDocuments>;
  closeAttachments: () => void;
}): ReactElement {
  return (
    <div
      id="registration-attachments"
      ref={panel}
      role="region"
      aria-label={copyPt.attachments}
      tabIndex={-1}
      className={styles.panelMotion}
      data-open={attachments}
      inert={!attachments}
    >
      <TeacherDocumentPanel documents={documents} onClose={closeAttachments} />
    </div>
  );
}
