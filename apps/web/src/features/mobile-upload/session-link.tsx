"use client";
import copyPt from "../../i18n/pt";
import { useEffect, useState, type ReactElement } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Check, Copy, ExternalLink } from "lucide-react";
import { Button, ToastAlert } from "@lazuli/ui";
import styles from "./mobile-upload.module.css";
/** The address a phone can open, which may differ from this computer's. Null while it is unknown. */
export function useMobileDestination(url: string | undefined): string | null {
  const [originReady, setOriginReady] = useState(false);
  const [mobileOrigin, setMobileOrigin] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    void fetch("/api/mobile-upload-origin")
      .then(async (response) => {
        if (!response.ok) return;
        const data = (await response.json()) as { origin: string | null };
        if (active) setMobileOrigin(data.origin);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setOriginReady(true);
      });
    return () => {
      active = false;
    };
  }, []);
  if (!originReady || !url) return null;
  return mobileOrigin ? url.replace(location.origin, mobileOrigin) : url;
}

export function MobileUploadLink({ url }: { url?: string | undefined }): ReactElement {
  const destination = useMobileDestination(url);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  return (
    <div className={styles.stack}>
      <div className={styles.qr} aria-busy={!destination}>
        {destination ? (
          <QRCodeSVG
            value={destination}
            size={192}
            marginSize={4}
            title={copyPt.sendDocumentsOverYourPhone}
          />
        ) : (
          <p role="status" className={styles.qrPending}>
            {copyPt.preparingQrCodeEllipsis}
          </p>
        )}
      </div>
      <div className={`${styles.actions} ${styles.qrActions}`}>
        <Button
          type="button"
          size="icon-sm"
          variant="secondary"
          aria-label={copied ? copyPt.copyedLink : copyPt.copyLink}
          title={copied ? copyPt.copyedLink : copyPt.copyLink}
          disabled={!destination}
          onClick={() => {
            if (!destination) return;
            void navigator.clipboard
              .writeText(destination)
              .then(() => setCopied(true))
              .catch(() => setError(copyPt.couldNotCopyUseOpenLink));
          }}
        >
          {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
        </Button>
        <Button
          size="icon-sm"
          variant="secondary"
          disabled={!destination}
          nativeButton={false}
          render={<a href={destination ?? undefined} target="_blank" rel="noreferrer" />}
          aria-label={copyPt.openLink}
          title={copyPt.openLink}
        >
          <ExternalLink aria-hidden="true" />
        </Button>
      </div>
      {error && <ToastAlert variant="warning">{error}</ToastAlert>}
    </div>
  );
}
