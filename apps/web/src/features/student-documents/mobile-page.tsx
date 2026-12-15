"use client";
import copyPt from "../../i18n/pt";
import { useEffect, useState, type ReactElement } from "react";
import { ArrowLeft, ArrowRight, Check, FileText, LoaderCircle } from "lucide-react";
import { ToastAlert, Button } from "@lazuli/ui";
import { CapturePageFrame } from "~/features/mobile-upload/capture-page-frame";
import {
  ENROLLMENT_DOCUMENTS,
  captureRequest,
  statusLabel,
  type CaptureSession,
  type CapturedDocument,
  type DocumentDefinition,
} from "./model";
import { DeleteDocumentButton } from "./delete-document-button";
import { DocumentCapture } from "./capture";
import { DocumentReviewNotice } from "./review-notice";
import { DocumentResult, isDocumentProcessing } from "./result";
import { readMobileHash } from "./mobile-target";
import { useCaptureSession } from "./use-capture-session";
import styles from "./documents.module.css";

export function DocumentMobilePage(): ReactElement {
  const [token, setToken] = useState("");
  const [selected, setSelected] = useState<DocumentDefinition | null>(null);
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    const { token: opened, target } = readMobileHash(location.hash);
    setToken(opened);
    if (!target) return;
    setSelected(target);
    setEditing(true);
  }, []);
  const state = useCaptureSession(token);
  const [busy, setBusy] = useState(false);
  const result = selected ? state.session?.documents[selected.id] : undefined;
  function select(document: DocumentDefinition): void {
    setSelected(document);
    setEditing(!state.session?.documents[document.id]);
  }
  return (
    <CapturePageFrame
      back={
        selected &&
        state.error !== "closed" && (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            disabled={busy}
            aria-label={copyPt.backToAttachments}
            title={copyPt.backToAttachments}
            onClick={() => setSelected(null)}
          >
            <ArrowLeft aria-hidden="true" />
          </Button>
        )
      }
    >
      <MobilePageContent
        token={token}
        state={state}
        selected={selected}
        result={result}
        editing={editing}
        busy={busy}
        onSelect={select}
        setSelected={setSelected}
        setEditing={setEditing}
        setBusy={setBusy}
      />
    </CapturePageFrame>
  );
}
type MobilePageProps = {
  token: string;
  state: ReturnType<typeof useCaptureSession>;
  selected: DocumentDefinition | null;
  result: CapturedDocument | undefined;
  editing: boolean;
  busy: boolean;
  onSelect: (document: DocumentDefinition) => void;
  setSelected: (document: DocumentDefinition | null) => void;
  setEditing: (editing: boolean) => void;
  setBusy: (busy: boolean) => void;
};
type MobileSelectedProps = Omit<MobilePageProps, "onSelect" | "selected"> & {
  selected: DocumentDefinition;
};
function MobilePageContent({
  token,
  state,
  selected,
  result,
  editing,
  busy,
  onSelect,
  setSelected,
  setEditing,
  setBusy,
}: MobilePageProps): ReactElement {
  if (state.error === "closed")
    return (
      <>
        <h1>{copyPt.sessionEnded}</h1>
        <p>{copyPt.openNewQrCodeRegistryContinueUploadedRemainSystem}</p>
      </>
    );
  return (
    <>
      {state.error && (
        <ToastAlert variant="warning">{copyPt.noConnectionTryingAgainEllipsis}</ToastAlert>
      )}
      {selected ? (
        <MobileSelectedDocument
          token={token}
          state={state}
          selected={selected}
          result={result}
          editing={editing}
          busy={busy}
          setSelected={setSelected}
          setEditing={setEditing}
          setBusy={setBusy}
        />
      ) : (
        <MobileDocumentList token={token} session={state.session} onSelect={onSelect} />
      )}
    </>
  );
}
function MobileSelectedDocument({
  token,
  state,
  selected,
  result,
  editing,
  busy,
  setSelected,
  setEditing,
  setBusy,
}: MobileSelectedProps): ReactElement {
  if (!result || editing)
    return (
      <MobileDocumentEditor
        token={token}
        state={state}
        selected={selected}
        result={result}
        setSelected={setSelected}
        setEditing={setEditing}
        setBusy={setBusy}
      />
    );
  return (
    <>
      <header>
        <h1>{selected.title}</h1>
      </header>
      <DocumentResult token={token} document={selected} result={result} />
      <MobileDocumentActions
        token={token}
        state={state}
        selected={selected}
        result={result}
        busy={busy}
        setSelected={setSelected}
        setEditing={setEditing}
        setBusy={setBusy}
      />
    </>
  );
}
function MobileDocumentActions({
  token,
  state,
  selected,
  result,
  busy,
  setSelected,
  setEditing,
  setBusy,
}: Omit<MobileSelectedProps, "editing">): ReactElement {
  return (
    <div className={styles.actions}>
      <Button type="button" variant="secondary" onClick={() => setSelected(null)}>
        {copyPt.continueWithAttachments}
      </Button>
      {!isDocumentProcessing(result) && (
        <Button type="button" variant="ghost" disabled={busy} onClick={() => setEditing(true)}>
          {copyPt.exchangeFile}
        </Button>
      )}
      <DeleteDocumentButton
        title={selected.title}
        onBusyChange={setBusy}
        onDelete={async () => {
          await captureRequest(token, { path: `/${selected.id}`, options: { method: "DELETE" } });
        }}
        onDeleted={() => {
          setSelected(null);
          void state.refresh();
        }}
      />
    </div>
  );
}
function MobileDocumentEditor({
  token,
  state,
  selected,
  result,
  setSelected,
  setEditing,
  setBusy,
}: Omit<MobileSelectedProps, "editing" | "busy">): ReactElement {
  return (
    <DocumentCapture
      key={selected.id}
      camera
      hideBack
      onBusyChange={setBusy}
      document={selected}
      token={token}
      result={result}
      pollResult={false}
      onBack={() => setSelected(null)}
      onSent={() => {
        void state.refresh().then(() => setEditing(false));
      }}
    />
  );
}
function MobileDocumentList({
  token,
  session,
  onSelect,
}: {
  token: string;
  session: CaptureSession | null;
  onSelect: (document: DocumentDefinition) => void;
}): ReactElement {
  return (
    <>
      <header>
        <h1>{copyPt.registerDocuments}</h1>
        <p>
          {token
            ? copyPt.sendPhotosOrPdfsHereFilesOpenLogComputer
            : copyPt.openPageThroughQrCodeRegistration}
        </p>
      </header>
      {session && (
        <div>
          {ENROLLMENT_DOCUMENTS.map((document) => (
            <MobileDocumentAction
              key={document.id}
              document={document}
              result={session.documents[document.id]}
              onSelect={onSelect}
            />
          ))}
        </div>
      )}
      {token && !session && <p role="status">{copyPt.openingSession}</p>}
      {token && (
        <>
          <p>{copyPt.jpgPngOrPdfPdfsUpTo5MbLabel}</p>
          <DocumentReviewNotice />
        </>
      )}
    </>
  );
}
function MobileDocumentAction({
  document,
  result,
  onSelect,
}: {
  document: DocumentDefinition;
  result: CapturedDocument | undefined;
  onSelect: (document: DocumentDefinition) => void;
}): ReactElement {
  let icon = <FileText aria-hidden="true" />;
  if (isDocumentProcessing(result))
    icon = <LoaderCircle className={styles.processingSpinner} aria-hidden="true" />;
  else if (result?.status === "done") icon = <Check aria-hidden="true" />;
  return (
    <button type="button" className={styles.documentAction} onClick={() => onSelect(document)}>
      {icon}
      <span>
        <strong>{document.title}</strong>
        <small>{document.detail}</small>
        <small>{statusLabel(result?.status)}</small>
      </span>
      <ArrowRight aria-hidden="true" />
    </button>
  );
}
