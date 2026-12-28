"use client";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { useState, type ReactElement } from "react";
import { Plus, Upload, UserRound } from "lucide-react";
import {
  Avatar,
  Button,
  Dialog,
  DialogBackdrop,
  DialogContent,
  DialogDescription,
  DialogPortal,
  DialogTitle,
  FileUpload,
  cn,
  toastManager,
} from "@lazuli/ui";
import { RegistrationDocumentLoading } from "~/features/students/profile/registration-document-preview";
import styles from "./documents.module.css";

export type ProfilePhotoViewProps = {
  subjectLabel: "aluno" | "docente" | "colaborador";
  maxSize: number;
  onPhotoError?: () => void;
  name: string;
  /** Entrance of the trigger when it replaces a loading block. */
  className?: string | undefined;
  photoUrl: string | undefined;
  loaded: boolean;
  busy: boolean;
  waitingForPhoto: boolean;
  loading: boolean;
  open: boolean;
  setLoaded: (loaded: boolean) => void;
  setOpen: (open: boolean) => void;
  onUpload: (file: File) => Promise<void>;
};

export function ProfilePhotoView(props: ProfilePhotoViewProps): ReactElement {
  return (
    <>
      <PhotoTrigger {...props} />
      <PhotoDialog {...props} />
    </>
  );
}

function PhotoTrigger({
  name,
  className,
  subjectLabel,
  photoUrl,
  setLoaded,
  setOpen,
  onPhotoError,
}: ProfilePhotoViewProps): ReactElement {
  const [failed, setFailed] = useState<string | null>(null);
  return (
    <button
      type="button"
      className={cn(styles.profilePhotoTrigger, className)}
      data-has-photo={Boolean(photoUrl)}
      aria-label={
        photoUrl
          ? formatMessage(copyPt.formatViewPhotoOf, name)
          : formatMessage(copyPt.formatAddPhotoOf, name)
      }
      title={
        photoUrl
          ? formatMessage(copyPt.formatViewPhotoOf2, subjectLabel)
          : formatMessage(copyPt.formatAddPhotoOf2, subjectLabel)
      }
      onClick={() => {
        setLoaded(false);
        setOpen(true);
      }}
    >
      <span className={styles.profilePhotoThumb}>
        {photoUrl && failed === photoUrl ? <Avatar aria-hidden="true" name={name} /> : null}
        {photoUrl && failed !== photoUrl ? (
          <img
            src={photoUrl}
            alt=""
            onError={() => {
              setFailed(photoUrl);
              onPhotoError?.();
            }}
          />
        ) : null}
        {photoUrl ? null : (
          <>
            <UserRound aria-hidden="true" />
            <span className={styles.profilePhotoAdd}>
              <Plus aria-hidden="true" />
            </span>
          </>
        )}
      </span>
    </button>
  );
}

function photoLoadingLabel(busy: boolean, waitingForPhoto: boolean): string {
  if (busy) return copyPt.sendingPhoto;
  return waitingForPhoto ? copyPt.processingPhotoEllipsis : copyPt.loadingPhoto;
}

function PhotoDialog(props: ProfilePhotoViewProps): ReactElement {
  const {
    name,
    subjectLabel,
    photoUrl,
    loaded,
    busy,
    waitingForPhoto,
    loading,
    open,
    setLoaded,
    setOpen,
    onPhotoError,
  } = props;
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!value && !busy) setOpen(false);
      }}
    >
      <DialogPortal>
        <DialogBackdrop />
        <DialogContent
          showCloseButton={false}
          className="profile-photo-viewer"
          data-empty={!photoUrl}
        >
          <DialogTitle className="sr-only">
            {copyPt.photoOf} {subjectLabel}
          </DialogTitle>
          <DialogDescription className="sr-only">{name}</DialogDescription>
          {photoUrl ? (
            <img
              className={styles.profilePhotoLarge}
              data-loaded={loaded && !busy && !waitingForPhoto}
              src={photoUrl}
              alt={formatMessage(copyPt.formatPhotoOf, name)}
              onLoad={() => setLoaded(true)}
              onError={onPhotoError}
            />
          ) : (
            <span className={styles.profilePhotoEmpty}>
              <UserRound aria-hidden="true" />
            </span>
          )}
          {loading && (
            <div className={styles.profilePhotoUploadLoading}>
              <RegistrationDocumentLoading label={photoLoadingLabel(busy, waitingForPhoto)} />
            </div>
          )}
          <PhotoFileUpload {...props} />
        </DialogContent>
      </DialogPortal>
    </Dialog>
  );
}

function PhotoFileUpload({
  maxSize,
  photoUrl,
  busy,
  waitingForPhoto,
  onUpload,
}: ProfilePhotoViewProps): ReactElement {
  return (
    <FileUpload
      compact
      className="student-photo-file-upload"
      value={[]}
      accept="image/jpeg,image/png"
      acceptLabel="JPG ou PNG"
      maxSize={maxSize}
      disabled={busy || waitingForPhoto}
      onValidationError={(message) => {
        if (message.trim()) toastManager.add({ title: message, type: "error" });
      }}
      onValueChange={(files) => {
        const file = files[0];
        if (file) void onUpload(file);
      }}
      renderTrigger={(picker) =>
        !busy && !waitingForPhoto ? (
          <Button
            type="button"
            variant="secondary"
            size="icon-sm"
            className="student-photo-upload-button"
            disabled={picker.disabled}
            aria-label={photoUrl ? copyPt.updatePhoto : copyPt.uploadPhoto}
            title={photoUrl ? copyPt.updatePhoto : copyPt.uploadPhoto}
            onClick={picker.open}
          >
            <Upload aria-hidden="true" />
          </Button>
        ) : null
      }
    />
  );
}
