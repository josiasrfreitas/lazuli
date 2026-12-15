"use client";

import { Button, ToastAlert } from "@lazuli/ui";
import { ArrowLeft, Check, Copy } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { useEffect, useRef, useState, type ReactElement } from "react";

import { useMobileDestination } from "~/features/mobile-upload/session-link";
import motion from "~/features/shared/form-motion.module.css";
import { mobileHash } from "~/features/student-documents/mobile-target";
import type { DocumentDefinition } from "~/features/student-documents/model";
import type { EnrollmentDocuments } from "~/features/student-documents/use-enrollment-documents";
import { formatMessage } from "../../../../i18n/format-message";
import copyPt from "../../../../i18n/pt";
import { Value } from "./fields";
import styles from "./phone-capture.module.css";

const QR_SIZE = 152;
const COPIED_MS = 2000;

type Status = "generating" | "waiting" | "received" | "closed";

const STATUS: Record<Status, string> = {
  generating: copyPt.creatingTheQrCode,
  waiting: copyPt.waitingForThePhone,
  received: copyPt.received,
  closed: copyPt.thisQrCodeIsNoLongerValid,
};

type Files = NonNullable<EnrollmentDocuments["query"]["data"]>["files"];
const version = (file: Files[number]): string => `${file.id}:${file.updatedAt.getTime()}`;

/** Files that arrived since the code was shown, the newest last. */
function useArrivals(files: Files | undefined): Files {
  const before = useRef<Set<string> | null>(null);
  if (files && before.current === null)
    before.current = new Set(files.map((file) => version(file)));
  const known = before.current;
  return known ? (files ?? []).filter((file) => !known.has(version(file))) : [];
}

function CopyLink({ url }: { url: string | null }): ReactElement {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = globalThis.setTimeout(() => setCopied(false), COPIED_MS);
    return () => globalThis.clearTimeout(timer);
  }, [copied]);
  if (failed && url)
    return (
      <Button
        nativeButton={false}
        render={<a href={url} rel="noreferrer" target="_blank" />}
        size="sm"
        variant="ghost"
      >
        {copyPt.openLink}
      </Button>
    );
  return (
    <Button
      disabled={!url}
      onClick={() => {
        if (!url) return;
        void navigator.clipboard
          .writeText(url)
          .then(() => setCopied(true))
          .catch(() => setFailed(true));
      }}
      size="sm"
      type="button"
      variant="ghost"
    >
      {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
      <Value>{copied ? copyPt.copyedLink : copyPt.copyLink}</Value>
    </Button>
  );
}

function helpText(status: Status, target: DocumentDefinition | null): string {
  if (status === "closed") return copyPt.whatWasAlreadySentStaysInTheDocuments;
  if (status === "received")
    return target
      ? copyPt.itIsAlreadyInTheListOfDocuments
      : copyPt.youCanSendAnotherWithTheSameCodeOr;
  return target
    ? copyPt.pointThePhoneCameraHereToSendThisAttachment
    : copyPt.pointThePhoneCameraHereAndChooseThereWhich;
}

/**
 * Takes the place of the list inside the column; the list comes back with what arrived. The code
 * lasts as long as the registration stays open: it is only out of use once the session is closed.
 */
export function PhoneCapture({
  documents,
  target,
  onBack,
}: {
  documents: EnrollmentDocuments;
  /** One named attachment, or null for the whole list. */
  target: DocumentDefinition | null;
  onBack: () => void;
}): ReactElement {
  const back = useRef<HTMLButtonElement>(null);
  useEffect(() => back.current?.focus({ preventScroll: true }), []);
  const { session, create, query, ensureSession } = documents;
  const url = useMobileDestination(
    session
      ? `${globalThis.location.origin}/documentos${mobileHash(session.token, target)}`
      : undefined,
  );
  const last = useArrivals(query.data?.files).at(-1);
  const status: Status = query.data?.closed
    ? "closed"
    : last
      ? "received"
      : url
        ? "waiting"
        : "generating";
  const title = target?.title ?? copyPt.sendOverThePhone;
  const failed = create.isError && !session;
  return (
    <section aria-label={copyPt.sendOverThePhone} className={`${styles.phone} ${motion.enter}`}>
      <header>
        <Button
          aria-label={copyPt.backToAttachments}
          onClick={onBack}
          ref={back}
          size="icon-sm"
          type="button"
          variant="ghost"
        >
          <ArrowLeft aria-hidden="true" />
        </Button>
        <h3 title={title}>{title}</h3>
      </header>
      {failed ? (
        <ToastAlert variant="destructive">
          {copyPt.couldNotGenerateQrCode}
          <Button
            onClick={() => void ensureSession().catch(() => {})}
            type="button"
            variant="ghost"
          >
            {copyPt.tryAgain2}
          </Button>
        </ToastAlert>
      ) : null}
      <div className={styles.code} data-status={status === "closed" ? "expired" : status}>
        {url ? (
          <QRCodeSVG
            className={motion.pop}
            marginSize={3}
            size={QR_SIZE}
            title={copyPt.sendDocumentsOverYourPhone}
            value={url}
          />
        ) : (
          <span aria-hidden="true" className={styles.making} />
        )}
      </div>
      <p aria-live="polite" className={styles.status} data-status={status}>
        {status === "received" ? (
          <Check aria-hidden="true" className={`size-4 ${motion.pop}`} />
        ) : null}
        {status === "waiting" ? <span aria-hidden="true" className={styles.pulse} /> : null}
        <Value>
          {last && status === "received" && last.title && !target
            ? formatMessage(copyPt.formatReceived3, last.title)
            : STATUS[status]}
        </Value>
      </p>
      <p className={styles.help}>{helpText(status, target)}</p>
      <footer>
        {status === "received" || status === "closed" ? (
          <Button onClick={onBack} size="sm" type="button" variant="secondary">
            {copyPt.backToTheList}
          </Button>
        ) : (
          <CopyLink url={url} />
        )}
      </footer>
    </section>
  );
}
