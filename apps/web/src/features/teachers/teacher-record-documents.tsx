"use client";
import copyPt from "../../i18n/pt";
import { useState, type ReactElement } from "react";
import { Check, ExternalLink, FileText, IdCard, Plus } from "lucide-react";
import { Button, FileUpload } from "@lazuli/ui";
import {
  DocumentsHeader,
  DocumentsLoading,
} from "../students/profile/registration-documents-loading";
import { DocumentThumbnail } from "../students/profile/registration-document-preview";
import { PdfPreview } from "../student-documents/pdf-preview";
import styles from "../students/profile/student-registration.module.css";
import {
  AttachmentLoadError,
  TeacherDocumentPanel,
  useAttachmentSend,
} from "./teacher-document-panel";
import { TEACHER_UPLOAD_CATEGORIES } from "./upload-categories";
import type { TeacherDocuments } from "./use-teacher-documents";

type SavedFile = TeacherDocuments["files"][number];
type Slot = { id: string; label: string; kind: string; file?: SavedFile };

function documentSlots(files: SavedFile[]): Slot[] {
  const saved = files
    .filter((file) => file.kind !== "PHOTO")
    .map((file) => ({ id: file.id, label: file.label, kind: file.kind, file }));
  return [
    ...TEACHER_UPLOAD_CATEGORIES.filter(
      (category) => category.id === "ID" || category.id === "CONTRACT",
    ).flatMap((category): Slot[] => {
      const matching = saved.filter((slot) => slot.kind === category.id);
      return matching.length > 0
        ? matching
        : [{ id: category.id, label: category.label, kind: category.id }];
    }),
    ...saved.filter((slot) => slot.kind !== "ID" && slot.kind !== "CONTRACT"),
  ];
}

export function TeacherRecordDocuments({
  documents,
}: {
  documents: TeacherDocuments;
}): ReactElement {
  const [selectedId, select] = useState("");
  const [managing, manage] = useState(false);
  const slots = documentSlots(documents.files);
  const selected =
    slots.find((slot) => slot.id === selectedId) ?? slots.find((slot) => slot.file) ?? slots[0];
  if (managing)
    return <TeacherDocumentPanel documents={documents} inRecord onClose={() => manage(false)} />;
  return (
    <section className={styles.documents} aria-label={copyPt.documentsOfTheTeacher}>
      <DocumentsHeader
        pending={documents.loading}
        count={documents.loadError ? undefined : slots.filter((slot) => slot.file).length}
      />
      {documents.loading && <DocumentsLoading />}
      {documents.loadError && <AttachmentLoadError documents={documents} />}
      {!documents.loading && !documents.loadError && (
        <>
          <div className={styles.documentSelector} role="group" aria-label={copyPt.selectDocument}>
            {slots.map((slot) => (
              <TeacherDocumentChoice
                key={slot.id}
                slot={slot}
                selected={slot.id === selected?.id}
                onSelect={() => select(slot.id)}
              />
            ))}
            <button
              type="button"
              className={styles.documentChoice}
              onClick={() => manage(true)}
              aria-label={copyPt.addAttachment}
            >
              <span className={styles.choicePlaceholder}>
                <Plus aria-hidden="true" />
              </span>
              <span className={styles.choiceLabel}>{copyPt.add}</span>
            </button>
          </div>
          {selected && (
            <TeacherDocumentStage
              key={selected.id}
              slot={selected}
              documents={documents}
              onManage={() => manage(true)}
            />
          )}
        </>
      )}
    </section>
  );
}

function TeacherDocumentChoice({
  slot,
  selected,
  onSelect,
}: {
  slot: Slot;
  selected: boolean;
  onSelect: () => void;
}): ReactElement {
  const Icon = slot.kind === "ID" ? IdCard : FileText;
  return (
    <button
      type="button"
      className={styles.documentChoice}
      aria-pressed={selected}
      onClick={onSelect}
    >
      {slot.file?.contentType.startsWith("image/") ? (
        <DocumentThumbnail src={`/api/teacher-files/${slot.file.id}`} />
      ) : (
        <span className={styles.choicePlaceholder}>
          <Icon aria-hidden="true" />
        </span>
      )}
      <span className={styles.choiceLabel}>{slot.label}</span>
      <span className={styles.choiceStatus}>
        {slot.file ? (
          <>
            <Check aria-hidden="true" />
            {copyPt.attached}
          </>
        ) : (
          copyPt.notAttached
        )}
      </span>
    </button>
  );
}

function TeacherDocumentStage({
  slot,
  documents,
  onManage,
}: {
  slot: Slot;
  documents: TeacherDocuments;
  onManage: () => void;
}): ReactElement {
  const file = slot.file;
  const url = file ? `/api/teacher-files/${file.id}` : "";

  return (
    <div className={styles.documentStage}>
      <div className={styles.previewTitle}>
        <h4>{slot.label}</h4>
        <span className={styles.documentStatus}>{file ? copyPt.attached : copyPt.notAttached}</span>
      </div>
      {file ? (
        file.contentType.startsWith("image/") ? (
          <div className={styles.preview}>
            <img src={url} data-loaded="true" alt={slot.label} />
          </div>
        ) : (
          <PdfPreview src={url} title={slot.label} showOpenLink={false} />
        )
      ) : (
        <EmptyPreview slot={slot} documents={documents} />
      )}

      <div className={styles.documentActions}>
        {file ? (
          <a href={url} className={styles.original} target="_blank" rel="noreferrer">
            <ExternalLink />
            {copyPt.openOriginal}
          </a>
        ) : (
          <span className={styles.uploadHint}>{copyPt.jpgPngOrPdfUpTo5Mb}</span>
        )}
        <Button variant="ghost" size="compact-responsive" onClick={onManage}>
          {copyPt.manageAttachments}
        </Button>
      </div>
    </div>
  );
}

function EmptyPreview({
  slot,
  documents,
}: {
  slot: Slot;
  documents: TeacherDocuments;
}): ReactElement {
  const { error, send } = useAttachmentSend(documents);
  const category = TEACHER_UPLOAD_CATEGORIES.find((item) => item.id === slot.kind);
  const Icon = slot.kind === "ID" ? IdCard : FileText;
  return (
    <>
      <div className={styles.preview} data-empty="true">
        <div className={styles.documentPlaceholder}>
          <Icon aria-hidden="true" />
          <div>
            <p>{copyPt.addThisDocumentToTheRegistration}</p>
            <span>{category?.subtitle}</span>
          </div>
          {category && (
            <FileUpload
              disabled={documents.busy}
              accept="image/jpeg,image/png,application/pdf"
              maxSize={5_242_880}
              value={[]}
              compact
              onValueChange={(files) => {
                const file = files[0];
                if (file) void send(category, file);
              }}
              renderTrigger={({ open, disabled }) => (
                <Button size="compact-responsive" disabled={disabled} onClick={open}>
                  <Plus />
                  {copyPt.attachDocument}
                </Button>
              )}
            />
          )}
        </div>
      </div>
      {error && <p role="alert">{error}</p>}
    </>
  );
}
