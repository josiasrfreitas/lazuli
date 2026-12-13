"use client";
import copyPt from "../../i18n/pt";
import { useEffect, useState, type ReactElement } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Check, Clock3, Copy, ExternalLink, Monitor, QrCode, RefreshCw } from "lucide-react";
import { ToastAlert, Badge, Button, Input } from "@lazuli/ui";
import type { ONLINE_WINDOW_MINUTES } from "@lazuli/validators";
import { QrWindowForm } from "./qr-fields";
import { attendanceTime } from "./location";
import type { AttendanceStatus } from "./staff-section";
import styles from "./teacher-page.module.css";
export type AttendanceShareAccess = { url: string; projectionUrl: string | null; expiresAt: Date };
type Props = {
  status: Pick<AttendanceStatus, "format" | "restriction"> & { active: boolean };
  access: AttendanceShareAccess | null;
  previousLink: boolean;
  pending: boolean;
  generating: boolean;
  error: string | undefined;
  minutes: (typeof ONLINE_WINDOW_MINUTES)[number];
  setMinutes: (value: (typeof ONLINE_WINDOW_MINUTES)[number]) => void;
  generate: () => void;
  close: () => void;
  embedded?: boolean | undefined;
};
export function AttendanceShareControls(props: Props): ReactElement {
  return (
    <section
      className={styles.sharePanel}
      data-embedded={props.embedded ? "true" : undefined}
      aria-label={copyPt.calledByQrCode}
    >
      {!props.embedded && (
        <div className={styles.shareHeading}>
          <QrCode className="size-4" aria-hidden />
          <h2>{copyPt.calledByQrCode}</h2>
          {props.status.active && <Badge variant="success">{copyPt.openMasculine}</Badge>}
        </div>
      )}
      <SharingContent {...props} />
      {props.status.active && !props.access && (
        <Button type="button" variant="ghost" disabled={props.pending} onClick={props.close}>
          {copyPt.closeLink}
        </Button>
      )}
      {props.error && <ToastAlert variant="destructive">{props.error}</ToastAlert>}
    </section>
  );
}
function SharingContent(props: Props): ReactElement {
  if (props.access) return <ActiveShare {...props} access={props.access} />;
  if (props.status.restriction) return <p className={styles.hint}>{props.status.restriction}</p>;
  let label = copyPt.openQrCodeAndLink;
  if (props.generating) label = "Abrindo…";
  else if (props.status.active) label = "Gerar novo QR Code";
  return (
    <>
      {props.previousLink && !props.status.active && (
        <p className={styles.hint}>
          {copyPt.thePreviousAccessClosedOpenAnotherReceivingAttendanceRecords}
        </p>
      )}
      <QrWindowForm
        minutes={props.minutes}
        change={props.setMinutes}
        active={props.status.active}
        format={props.status.format}
        submit={props.generate}
      />
      <Button
        variant="primary"
        size="lg"
        type="submit"
        form="open-attendance-link"
        disabled={props.pending}
      >
        <QrCode aria-hidden />
        {label}
      </Button>
    </>
  );
}
function ActiveShare(props: Props & { access: AttendanceShareAccess }): ReactElement {
  const { copied, copyError, copy } = useCopyLink(props.access);
  const url = props.access.url;
  return (
    <>
      <div className={styles.qr}>
        <div className={styles.qrFrame}>
          <QRCodeSVG
            value={url}
            size={QR_SIZE}
            marginSize={QUIET_ZONE}
            level="M"
            title={copyPt.qrCodeToConfirmAttendanceForThisLesson}
          />
        </div>
        <p className={styles.expiry}>
          <Clock3 className="size-4" aria-hidden />
          {copyPt.heReceivesAttendanceRecordsUntil} {attendanceTime(props.access.expiresAt)}
        </p>
      </div>
      <div className={styles.actions}>
        <Button variant="secondary" onClick={() => void copy()} disabled={props.pending}>
          {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
          {copied ? copyPt.copyedLink : copyPt.copyLink}
        </Button>
        {props.access.projectionUrl && (
          <Button
            variant="secondary"
            nativeButton={false}
            render={<a href={props.access.projectionUrl} target="_blank" rel="noreferrer" />}
          >
            <Monitor aria-hidden />
            {copyPt.project}
          </Button>
        )}
      </div>
      {copyError && <CopyFallback url={url} />}
      <div className={styles.actions}>
        <Button
          variant="ghost"
          size="sm"
          disabled={props.pending || Boolean(props.status.restriction)}
          onClick={props.generate}
        >
          <RefreshCw aria-hidden />
          {copyPt.renew}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          nativeButton={false}
          render={<a href={url} target="_blank" rel="noreferrer" />}
        >
          <ExternalLink aria-hidden />
          {copyPt.studentPage}
        </Button>
        <Button
          variant="destructive-ghost"
          size="sm"
          disabled={props.pending}
          onClick={props.close}
        >
          {copyPt.endAction}
        </Button>
      </div>
    </>
  );
}
const QR_SIZE = 256;
const QUIET_ZONE = 4;

function useCopyLink(access: AttendanceShareAccess): {
  copied: boolean;
  copyError: boolean;
  copy: () => Promise<void>;
} {
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  useEffect(() => {
    setCopied(false);
    setCopyError(false);
  }, [access.url, access.expiresAt]);
  async function copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(access.url);
      setCopied(true);
      setCopyError(false);
    } catch {
      setCopyError(true);
    }
  }
  return { copied, copyError, copy };
}

function CopyFallback({ url }: { url: string }): ReactElement {
  return (
    <div className="grid gap-2">
      <p className={styles.hint}>{copyPt.selectTheAddressToCopyLabel}</p>
      <Input
        readOnly
        value={url}
        aria-label={copyPt.studentAttendanceLink}
        onFocus={(event) => event.target.select()}
      />
    </div>
  );
}
