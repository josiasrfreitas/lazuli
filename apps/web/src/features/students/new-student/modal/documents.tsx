"use client";

import {
  Button,
  FileUpload,
  Input,
  ToastAlert,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@lazuli/ui";
import { missingRegistrationDocuments } from "@lazuli/domain";
import { Check, Paperclip, Plus, QrCode, X } from "lucide-react";
import { useState, type ReactElement, type ReactNode } from "react";

import { isFileProcessingStale } from "~/features/shared/file-job-toast";
import motion from "~/features/shared/form-motion.module.css";
import { MoreBelow, useMoreBelow } from "~/features/shared/more-below";
import {
  DOCUMENT_ACCEPT,
  DOCUMENT_ACCEPT_LABEL,
  DOCUMENT_SIZE_LABEL,
  DOCUMENT_SIZE_LIMITS,
  DOCUMENTS,
  statusLabel,
  type DocumentDefinition,
} from "~/features/student-documents/model";
import type { EnrollmentDocuments } from "~/features/student-documents/use-enrollment-documents";
import { trpc } from "~/lib/trpc";
import { formatMessage } from "../../../../i18n/format-message";
import copyPt from "../../../../i18n/pt";
import type { EnrollmentModel } from "../new-student-dialog";
import styles from "./documents.module.css";
import { Value } from "./fields";
import { PhoneCapture } from "./phone-capture";

const NAME_LIMIT = 100;
const MAX_SOURCE_BYTES = 26_214_400;

type DocumentFile = NonNullable<EnrollmentDocuments["query"]["data"]>["files"][number];
type Row = { document: DocumentDefinition; file: DocumentFile | undefined; extra: boolean };
/** Where the phone code is open: for the whole list, for one attachment, or nowhere. */
export type PhoneTarget = { document: DocumentDefinition | null } | null;

/** The papers of the registration, then the named extras, sent or still to be sent. */
export function documentRows({
  minor,
  documents,
}: {
  minor: boolean;
  documents: Pick<EnrollmentDocuments, "extras" | "query">;
}): Row[] {
  const files = documents.query.data?.files ?? [];
  const fileOf = (id: string): DocumentFile | undefined =>
    files.findLast((file) => file.kind === id);
  const required = new Set<string>(missingRegistrationDocuments(minor, []));
  const saved = files.flatMap((file): DocumentDefinition[] =>
    file.kind.startsWith("custom_")
      ? [
          {
            id: file.kind as `custom_${string}`,
            title: file.title ?? copyPt.document,
            detail: file.subtitle ?? "",
            extracts: false,
          },
        ]
      : [],
  );
  const extras = [
    ...new Map([...documents.extras, ...saved].map((document) => [document.id, document])).values(),
  ];
  return [
    ...DOCUMENTS.filter(({ id }) => required.has(id) || (id !== "payment" && fileOf(id))).map(
      (document) => ({ document, file: fileOf(document.id), extra: false }),
    ),
    ...extras.map((document) => ({ document, file: fileOf(document.id), extra: true })),
  ];
}

export function DocumentFilePicker({
  document,
  disabled = false,
  onFile,
  children,
}: {
  document: DocumentDefinition;
  disabled?: boolean;
  onFile: (file: File) => void;
  children: (picker: { open: () => void; disabled: boolean }) => ReactNode;
}): ReactElement {
  const photo = document.id === "photo";
  return (
    <FileUpload
      accept={photo ? "image/jpeg,image/png" : DOCUMENT_ACCEPT}
      acceptLabel={photo ? copyPt.jpgOrPng : DOCUMENT_ACCEPT_LABEL}
      className="contents"
      compact
      disabled={disabled}
      maxSize={MAX_SOURCE_BYTES}
      maxSizeByType={DOCUMENT_SIZE_LIMITS}
      onValueChange={(files) => {
        if (files[0]) onFile(files[0]);
      }}
      renderTrigger={children}
      sizeLabel={photo ? undefined : DOCUMENT_SIZE_LABEL}
      value={[]}
    />
  );
}

/** Opens the chosen file for checking and cropping; the session is prepared meanwhile. */
export function chooseFile(
  documents: EnrollmentDocuments,
  selection: { document: DocumentDefinition; file: File },
): void {
  documents.setSelection(selection);
  void documents.ensureSession().catch(() => {
    /* The preview offers the retry. */
  });
}

/** Asks on the line itself, in place of its buttons. */
function DeleteConfirmation({
  file,
  title,
  documents,
  onDone,
}: {
  file: DocumentFile;
  title: string;
  documents: EnrollmentDocuments;
  onDone: () => void;
}): ReactElement {
  const remove = trpc.studentDocuments.remove.useMutation();
  const utils = trpc.useUtils();
  const run = async (): Promise<void> => {
    documents.setCaptureBusy(true);
    try {
      await remove.mutateAsync({ id: file.id });
      documents.setExtras((extras) => extras.filter((extra) => extra.id !== file.kind));
      await Promise.all([
        utils.studentDocuments.list.invalidate(),
        utils.studentDocuments.photo.invalidate(),
        utils.studentDocuments.status.invalidate(),
        utils.dashboard.invalidate(),
      ]);
      onDone();
    } catch {
      /* The line keeps the question and shows the error. */
    } finally {
      documents.setCaptureBusy(false);
    }
  };
  return (
    <div
      aria-label={formatMessage(copyPt.formatDelete2, title)}
      className={`${styles.confirm} ${motion.enter}`}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.stopPropagation();
        onDone();
      }}
      role="alertdialog"
    >
      <span>{remove.isError ? copyPt.deleteAttachmentFailed : copyPt.deleteTheFile}</span>
      <Button
        autoFocus
        disabled={remove.isPending}
        onClick={onDone}
        size="sm"
        type="button"
        variant="ghost"
      >
        {copyPt.cancel}
      </Button>
      <Button
        loading={remove.isPending}
        onClick={() => void run()}
        size="sm"
        type="button"
        variant="destructive"
      >
        {copyPt.delete}
      </Button>
    </div>
  );
}

type RowProps = { row: Row; documents: EnrollmentDocuments };

function rowStatus(file: DocumentFile | undefined): "missing" | "sending" | "sent" | "failed" {
  if (!file) return "missing";
  if (file.status === "FAILED") return "failed";
  const working = file.status === "RECEIVED" || file.status === "PROCESSING";
  return working && !isFileProcessingStale(file) ? "sending" : "sent";
}

/** The name opens a sent file for checking; what is missing only shows what is expected. */
function DocumentName({ row, documents }: RowProps): ReactElement {
  const { document, file } = row;
  const { title } = document;
  return (
    <span className={styles.copy}>
      {file ? (
        <button
          aria-label={formatMessage(copyPt.formatCheck, title)}
          onClick={() => documents.setSelection({ document })}
          title={title}
          type="button"
        >
          {title}
        </button>
      ) : (
        <strong title={title}>{title}</strong>
      )}
      <small aria-live="polite">
        <Value>{file ? statusLabel(file.status) : document.detail || copyPt.optional}</Value>
      </small>
    </span>
  );
}

function SendButton({ row: { document }, documents }: RowProps): ReactElement {
  return (
    <DocumentFilePicker
      disabled={documents.captureBusy}
      document={document}
      onFile={(file) => chooseFile(documents, { document, file })}
    >
      {(picker) => (
        <Button
          aria-label={formatMessage(copyPt.formatSend, document.title)}
          disabled={picker.disabled}
          onClick={picker.open}
          size="sm"
          type="button"
          variant="secondary"
        >
          {copyPt.send}
        </Button>
      )}
    </DocumentFilePicker>
  );
}

function RemoveButton({
  row: { document, file },
  documents,
  onConfirm,
}: RowProps & { onConfirm: () => void }): ReactElement {
  return (
    <Button
      aria-label={formatMessage(copyPt.formatRemove, document.title)}
      disabled={documents.captureBusy}
      onClick={() => {
        if (file) onConfirm();
        else documents.setExtras((extras) => extras.filter((item) => item.id !== document.id));
      }}
      size="icon-sm"
      type="button"
      variant="ghost"
    >
      <X aria-hidden="true" />
    </Button>
  );
}

function DocumentRow({ row, documents }: RowProps): ReactElement {
  const [confirming, setConfirming] = useState(false);
  const { document, file, extra } = row;
  if (confirming && file)
    return (
      <li className={styles.item} data-confirming>
        <DeleteConfirmation
          documents={documents}
          file={file}
          onDone={() => setConfirming(false)}
          title={document.title}
        />
      </li>
    );
  const status = rowStatus(file);
  const moving = [extra && motion.enter, status === "sending" && motion.sending];
  return (
    <li
      className={[styles.item, ...moving].filter(Boolean).join(" ")}
      data-document={document.id}
      data-status={status}
    >
      <span className={styles.icon}>
        {file ? (
          <Check aria-hidden="true" className={`size-4 ${motion.pop}`} />
        ) : (
          <Paperclip aria-hidden="true" className="size-4" />
        )}
      </span>
      <DocumentName documents={documents} row={row} />
      <span className={styles.rowActions}>
        {file ? null : <SendButton documents={documents} row={row} />}
        {file || extra ? (
          <RemoveButton documents={documents} onConfirm={() => setConfirming(true)} row={row} />
        ) : null}
      </span>
    </li>
  );
}

function PhoneButton({
  label,
  onClick,
  disabled = false,
  variant = "ghost",
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  variant?: "ghost" | "secondary";
}): ReactElement {
  return (
    <Tooltip>
      <TooltipTrigger
        aria-label={label}
        disabled={disabled}
        onClick={onClick}
        render={<Button size="icon-sm" type="button" variant={variant} />}
      >
        <QrCode aria-hidden="true" />
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

function NewAttachmentActions({
  picker,
  onPhone,
  onDone,
}: {
  picker: { open: () => void; disabled: boolean };
  onPhone: () => void;
  onDone: () => void;
}): ReactElement {
  return (
    <div className={styles.addingActions}>
      <Button
        disabled={picker.disabled}
        onClick={picker.open}
        size="sm"
        type="button"
        variant="secondary"
      >
        {copyPt.chooseFile}
      </Button>
      <PhoneButton
        disabled={picker.disabled}
        label={copyPt.sendThisAttachmentFromThePhone}
        onClick={onPhone}
        variant="secondary"
      />
      <Button onClick={onDone} size="sm" type="button" variant="ghost">
        {copyPt.cancel}
      </Button>
    </div>
  );
}

/** A name first, then how the file arrives: from this computer or from the phone. */
function NewAttachment({
  documents,
  onPhone,
  onDone,
}: {
  documents: EnrollmentDocuments;
  onPhone: (document: DocumentDefinition) => void;
  onDone: () => void;
}): ReactElement {
  const [title, setTitle] = useState("");
  const [id] = useState(() => `custom_${crypto.randomUUID()}` as const);
  const name = title.trim();
  const document: DocumentDefinition = { id, title: name, detail: "", extracts: false };
  const add = (): void => {
    documents.setExtras((extras) => [...extras, document]);
    onDone();
  };
  return (
    <div
      className={`${styles.adding} ${motion.enter}`}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.stopPropagation();
        onDone();
      }}
    >
      <DocumentFilePicker
        disabled={!name || documents.captureBusy}
        document={document}
        onFile={(file) => {
          add();
          chooseFile(documents, { document, file });
        }}
      >
        {(picker) => (
          <>
            <Input
              aria-label={copyPt.attachmentName}
              autoComplete="off"
              autoFocus
              maxLength={NAME_LIMIT}
              name="attachmentName"
              onChange={(event) => setTitle(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== "Enter") return;
                event.preventDefault();
                if (name) picker.open();
              }}
              placeholder={copyPt.nameEGSchoolTranscript}
              size="sm"
              value={title}
            />
            <NewAttachmentActions
              onDone={onDone}
              onPhone={() => {
                add();
                onPhone(document);
              }}
              picker={picker}
            />
          </>
        )}
      </DocumentFilePicker>
    </div>
  );
}

/** Every document of the registration with its state. Only the list scrolls when it gets long. */
export function Documents({
  model,
  phone,
  onPhone,
}: {
  model: EnrollmentModel;
  phone: PhoneTarget;
  onPhone: (target: PhoneTarget) => void;
}): ReactElement {
  const [adding, setAdding] = useState(false);
  const { documents, minor } = model;
  const rows = documentRows({ minor, documents });
  const more = useMoreBelow(rows.length);
  const sent = rows.filter(({ file }) => file).length;
  const openPhone = (document: DocumentDefinition | null): void => {
    onPhone({ document });
    void documents.ensureSession().catch(() => {
      /* The phone view offers the retry. */
    });
  };
  if (phone)
    return (
      <PhoneCapture documents={documents} onBack={() => onPhone(null)} target={phone.document} />
    );
  return (
    <section aria-label={copyPt.documents} className={`${styles.documents} ${motion.enter}`}>
      <header className={styles.head}>
        <h3>{copyPt.documents}</h3>
        <span>
          <Value>{formatMessage(copyPt.formatOfSent, sent, rows.length)}</Value>
        </span>
        <PhoneButton label={copyPt.sendOverThePhone} onClick={() => openPhone(null)} />
      </header>
      <div className={styles.scroll}>
        <ul className={`${styles.items} scrollbar-subtle`} ref={more.ref}>
          {rows.map((row) => (
            <DocumentRow documents={documents} key={row.document.id} row={row} />
          ))}
        </ul>
        <MoreBelow more={more} noun={[copyPt.document2, copyPt.documents2]} />
      </div>
      {documents.query.isError ? (
        <ToastAlert variant="warning">
          {copyPt.couldNotUpdateAttachmentsTryingAgainEllipsis}
        </ToastAlert>
      ) : null}
      {adding ? (
        <NewAttachment documents={documents} onDone={() => setAdding(false)} onPhone={openPhone} />
      ) : (
        <div className={styles.add}>
          <Button onClick={() => setAdding(true)} size="sm" type="button" variant="ghost">
            <Plus aria-hidden="true" />
            {copyPt.addAnotherAttachment}
          </Button>
        </div>
      )}
    </section>
  );
}
