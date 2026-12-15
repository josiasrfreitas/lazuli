"use client";

import { Button, ToastAlert } from "@lazuli/ui";
import { ArrowLeft, RefreshCw } from "lucide-react";
import { useEffect, useRef, type ReactElement } from "react";

import motion from "~/features/shared/form-motion.module.css";
import { DocumentCapture } from "~/features/student-documents/capture";
import { PdfPreview } from "~/features/student-documents/pdf-preview";
import { DocumentProcessing, ExtractedDocumentData } from "~/features/student-documents/result";
import type {
  DocumentSelection,
  EnrollmentDocuments,
} from "~/features/student-documents/use-enrollment-documents";
import copyPt from "../../../../i18n/pt";
import styles from "./document-stage.module.css";
import { chooseFile, DocumentFilePicker } from "./documents";

type StageProps = { documents: EnrollmentDocuments; selection: DocumentSelection };

/** Crop, check and send a file that was just chosen. */
function Capture({ documents, selection }: StageProps): ReactElement {
  const { session, create, ensureSession } = documents;
  if (session)
    return (
      <DocumentCapture
        document={selection.document}
        embedded
        initialFile={selection.file}
        key={`${selection.document.id}:${selection.file?.lastModified}`}
        onBack={() => documents.setSelection(null)}
        onBusyChange={documents.setCaptureBusy}
        onSent={() => {
          void documents.query.refetch();
          documents.setCaptureBusy(false);
          documents.setSelection({ document: selection.document });
        }}
        token={session.token}
      />
    );
  if (!create.isError) return <p role="status">{copyPt.preparingDispatchEllipsis}</p>;
  return (
    <ToastAlert variant="destructive">
      {copyPt.unableToPrepareUploadYourFileRemainsSelected}
      <Button onClick={() => void ensureSession().catch(() => {})} type="button" variant="ghost">
        {copyPt.tryAgain2}
      </Button>
    </ToastAlert>
  );
}

/** The sent file beside what was read from it. */
function Sent({ documents, selection }: StageProps): ReactElement {
  const { document } = selection;
  const file = documents.query.data?.files.findLast((item) => item.kind === document.id);
  if (!file) return <p role="status">{copyPt.savingFileEllipsis}</p>;
  const url = `/api/student-document-files/${file.id}?v=${file.updatedAt.getTime()}`;
  return (
    <>
      <div className={styles.line}>
        <DocumentProcessing
          extracts={document.extracts}
          result={{
            status: file.status,
            revision: file.updatedAt.toISOString(),
            format: file.format,
          }}
        />
        <DocumentFilePicker
          disabled={documents.captureBusy}
          document={document}
          onFile={(chosen) => chooseFile(documents, { document, file: chosen })}
        >
          {(picker) => (
            <Button
              disabled={picker.disabled}
              onClick={picker.open}
              size="sm"
              type="button"
              variant="secondary"
            >
              <RefreshCw aria-hidden="true" />
              {copyPt.exchangeFile}
            </Button>
          )}
        </DocumentFilePicker>
      </div>
      <div className={styles.sent} data-extracts={document.extracts || undefined}>
        {file.format === "pdf" ? (
          <PdfPreview src={url} title={document.title} />
        ) : (
          <img alt={document.title} className={motion.enter} src={url} />
        )}
        {document.extracts ? <ExtractedDocumentData extraction={file.extraction} /> : null}
      </div>
    </>
  );
}

function focusRow(dialog: Element | null | undefined, id: string): void {
  requestAnimationFrame(() => {
    if (globalThis.document.activeElement !== globalThis.document.body) return;
    const row = `[data-document="${CSS.escape(id)}"]`;
    dialog
      ?.querySelector<HTMLElement>(`${row} button:not(:disabled)`)
      ?.focus({ preventScroll: true });
  });
}

/**
 * A file takes the place of the form while it is cropped or checked, inside the same modal. Going
 * back, or Esc, leaves only this view: the form is still there with everything that was typed.
 */
export function DocumentStage({ documents, selection }: StageProps): ReactElement {
  const back = useRef<HTMLButtonElement>(null);
  const { document, file } = selection;
  useEffect(() => {
    const dialog = back.current?.closest('[data-slot="dialog-content"]');
    back.current?.focus({ preventScroll: true });
    // Leaving gives the focus back to the line of this document, not to the page.
    return () => focusRow(dialog, document.id);
  }, [document.id]);
  return (
    <section aria-label={document.title} className={`${styles.stage} ${motion.enter}`}>
      <header className={styles.head}>
        <Button
          aria-label={copyPt.backToRegistration}
          disabled={documents.captureBusy}
          onClick={() => documents.setSelection(null)}
          ref={back}
          size="icon-sm"
          type="button"
          variant="ghost"
        >
          <ArrowLeft aria-hidden="true" />
        </Button>
        <div>
          <h3>{document.title}</h3>
          <p>
            {file
              ? copyPt.checkTheFileBeforeUploading
              : copyPt.automaticReadingMayContainErrorsReviewAttachmentsOriginalDocuments}
          </p>
        </div>
      </header>
      <div className={`${styles.body} scrollbar-subtle`}>
        {file ? (
          <Capture documents={documents} selection={selection} />
        ) : (
          <Sent documents={documents} selection={selection} />
        )}
      </div>
    </section>
  );
}
