import copyPt from "../../i18n/pt";
import { useState, type ReactElement } from "react";
import { QrCode } from "lucide-react";
import {
  ToastAlert,
  Button,
  Dialog,
  DialogPortal,
  DialogBackdrop,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@lazuli/ui";
import type { EnrollmentDocuments } from "./use-enrollment-documents";
import { DocumentReviewNotice } from "./review-notice";
import { MobileUploadLink } from "~/features/mobile-upload/session-link";

export function DocumentQrButton({
  documents,
  disabled = false,
}: {
  documents: EnrollmentDocuments;
  disabled?: boolean;
}): ReactElement {
  const [open, setOpen] = useState(false);
  function prepare(): void {
    setOpen(true);
    void documents.ensureSession().catch(() => {
      /* Dialog owns retry. */
    });
  }
  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        disabled={disabled}
        onClick={prepare}
        aria-label={copyPt.generateQrCodeToSendDocumentsOverYourPhone}
        title={copyPt.sendDocumentsOverYourPhone}
      >
        <QrCode aria-hidden="true" />
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogPortal>
          <DialogBackdrop />
          <QrDialogContent documents={documents} onRetry={prepare} />
        </DialogPortal>
      </Dialog>
    </>
  );
}
function QrDialogContent({
  documents,
  onRetry,
}: {
  documents: EnrollmentDocuments;
  onRetry: () => void;
}): ReactElement {
  return (
    <DialogContent className="gap-4">
      <DialogHeader>
        <DialogTitle>{copyPt.sendOverThePhone}</DialogTitle>
        <DialogDescription>
          {copyPt.scanQrCodeSendDocumentsKeepRecordOpenComputer}
        </DialogDescription>
      </DialogHeader>
      <QrDialogState documents={documents} onRetry={onRetry} />
      <DocumentReviewNotice />
    </DialogContent>
  );
}
function QrDialogState({
  documents,
  onRetry,
}: {
  documents: EnrollmentDocuments;
  onRetry: () => void;
}): ReactElement {
  if (documents.session) return <SessionLink token={documents.session.token} />;
  if (!documents.create.isError) return <p role="status">{copyPt.preparingQrCodeEllipsis}</p>;
  return (
    <ToastAlert variant="destructive">
      {copyPt.couldNotGenerateQrCode}
      <Button type="button" variant="ghost" onClick={onRetry}>
        {copyPt.tryAgain2}
      </Button>
    </ToastAlert>
  );
}
export function SessionLink({ token }: { token: string }): ReactElement {
  return <MobileUploadLink url={`${location.origin}/documentos#${token}`} />;
}
