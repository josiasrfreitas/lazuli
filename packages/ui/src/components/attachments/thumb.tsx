import { useState, type ReactElement } from "react";

import { FileText, TriangleAlert } from "lucide-react";

import { isImage, type AttachmentFile } from "./model";

type Pictured = Pick<AttachmentFile, "type" | "url" | "state">;

function Picture({ file }: { file: Pictured }): ReactElement {
  const [failed, setFailed] = useState(false);
  if (file.state === "failed" || file.state === "refused")
    return <TriangleAlert className="size-4 text-destructive" />;
  if (!isImage(file) || !file.url || failed) return <FileText className="size-4" />;
  return (
    <img
      alt=""
      className="size-full object-cover"
      decoding="async"
      loading="lazy"
      onError={() => setFailed(true)}
      src={file.url}
    />
  );
}

/** A small picture of the file, its kind, or the sign that it did not go. */
export function AttachmentThumb({ file }: { file: Pictured }): ReactElement {
  return (
    <span
      aria-hidden="true"
      className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-md bg-background text-icon"
    >
      <Picture file={file} key={file.url} />
    </span>
  );
}
