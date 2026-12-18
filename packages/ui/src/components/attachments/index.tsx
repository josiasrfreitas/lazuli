"use client";

import { useRef, useState, type ReactElement } from "react";

import { Paperclip, RotateCw, X } from "lucide-react";

import copyPt from "../../i18n/pt.json";
import { AttachmentRow } from "../attachment-panel";
import { Button } from "../button";
import {
  Dialog,
  DialogBackdrop,
  DialogContent,
  DialogHeader,
  DialogPortal,
  DialogTitle,
} from "../dialog";
import { formatFileSize } from "../file-upload";
import { IconAction } from "../icon-action";
import { isImage, type AttachmentFile } from "./model";
import { AttachmentThumb } from "./thumb";
import type { Attachments } from "./use-attachments";

/** Only opens the picker: `useAttachments` checks the limits for every way in. */
export function AttachButton({
  onFiles,
  accept,
  label = copyPt.attachPdfOrPhoto,
}: {
  onFiles: (files: File[]) => void;
  accept?: string | undefined;
  label?: string;
}): ReactElement {
  const picker = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        accept={accept}
        aria-hidden="true"
        className="hidden"
        multiple
        onChange={(event) => {
          onFiles([...(event.target.files ?? [])]);
          event.target.value = "";
        }}
        ref={picker}
        tabIndex={-1}
        type="file"
      />
      <IconAction
        icon={<Paperclip aria-hidden="true" />}
        label={label}
        onClick={() => picker.current?.click()}
      />
    </>
  );
}

/** Files being written together with something else, each with its own state. */
export function AttachmentEditor({
  files,
  retry,
  remove,
}: Omit<Attachments, "add">): ReactElement | null {
  if (files.length === 0) return null;
  return (
    <ul aria-label={copyPt.attachments} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
      {files.map((file) => (
        <AttachmentRow
          file={file}
          key={file.id}
          subtitle={formatFileSize(file.size)}
          title={file.name}
          variant="plain"
        >
          {file.state === "failed" && file.source && (
            <Button onClick={() => retry(file.id)} size="sm" variant="secondary">
              <RotateCw aria-hidden="true" />
              {copyPt.tryAgain}
            </Button>
          )}
          <IconAction
            hint={copyPt.remove}
            icon={<X aria-hidden="true" />}
            label={`Remover ${file.name}`}
            onClick={() => remove(file.id)}
          />
        </AttachmentRow>
      ))}
    </ul>
  );
}

function Preview({ file }: { file: AttachmentFile }): ReactElement {
  const [failed, setFailed] = useState(false);
  if (failed)
    return (
      <p className="py-10 text-center text-muted-foreground" role="alert">
        {copyPt.fileDidNotOpen}
      </p>
    );
  if (isImage(file))
    return (
      <img
        alt={file.name}
        className="max-h-[70dvh] min-h-0 w-full rounded-md object-contain"
        onError={() => setFailed(true)}
        src={file.url}
      />
    );
  return <iframe className="h-[70dvh] w-full rounded-md" src={file.url} title={file.name} />;
}

/** Files already kept: one click to see each, without leaving the page. */
export function AttachmentList({
  files,
}: {
  files: readonly AttachmentFile[];
}): ReactElement | null {
  const [shown, setShown] = useState<AttachmentFile | null>(null);
  const [open, setOpen] = useState(false);
  if (files.length === 0) return null;
  return (
    <>
      <ul aria-label={copyPt.attachments} className="flex flex-wrap gap-2">
        {files.map((file) => (
          <li className="min-w-0 max-w-full" key={file.id}>
            <Button
              aria-label={`Ver ${file.name}`}
              className="h-auto min-w-0 max-w-64 justify-start p-1 pr-3"
              onClick={() => {
                setShown(file);
                setOpen(true);
              }}
              size="sm"
              translate="no"
              variant="secondary"
            >
              <AttachmentThumb file={file} />
              <span className="truncate">{file.name}</span>
            </Button>
          </li>
        ))}
      </ul>
      <Dialog onOpenChange={setOpen} open={open}>
        <DialogPortal>
          <DialogBackdrop />
          <DialogContent className="gap-4 md:max-w-3xl">
            <DialogHeader>
              <DialogTitle className="truncate" translate="no">
                {shown?.name}
              </DialogTitle>
            </DialogHeader>
            {shown && <Preview file={shown} key={shown.id} />}
          </DialogContent>
        </DialogPortal>
      </Dialog>
    </>
  );
}
