import copyPt from "../../i18n/pt";
import { QrCode } from "lucide-react";
import { toastManager } from "@lazuli/ui";

const SESSION_KEY = "lazuli:mobile-upload-hint-seen";
let shown = false;

/** One hint per browser tab session, including modal remounts and reloads. */
export function showMobileUploadHint(): (() => void) | undefined {
  if (shown) return;
  shown = true;
  try {
    if (sessionStorage.getItem(SESSION_KEY)) return;
    sessionStorage.setItem(SESSION_KEY, "1");
  } catch {
    // Keep the in-memory guard when browser storage is unavailable.
  }
  const id = toastManager.add({
    type: "onboarding",
    title: copyPt.uploadFromYourPhone,
    description: (
      <>
        {copyPt.inTheAttachmentPanelClickTheQrCodeIcon}{" "}
        <QrCode aria-hidden="true" className="inline-block size-4 align-text-bottom" />
        {copyPt.scanTheCodeWithYourPhoneToUploadPhotos}
      </>
    ),
    timeout: 6500,
  });
  return () => toastManager.close(id);
}
