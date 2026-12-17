import type { AttachmentUpload } from "@lazuli/ui";

import copyPt from "../../i18n/pt";

const PERCENT = 100;
const OK = 200;
const REDIRECT = 300;
const ENDPOINT = "/api/note-files";

/** Sends one file to the private store, telling how far it went; the note claims it on saving. */
export const uploadNoteFile: AttachmentUpload = (file, { onProgress, signal }) =>
  new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("POST", ENDPOINT);
    request.setRequestHeader("Content-Type", file.type);
    request.setRequestHeader(
      "X-Upload-Metadata",
      encodeURIComponent(
        JSON.stringify({ fileName: file.name, contentType: file.type, byteLength: file.size }),
      ),
    );
    request.responseType = "json";
    request.upload.addEventListener("progress", (event) => {
      if (event.lengthComputable) onProgress((event.loaded / event.total) * PERCENT);
    });
    request.addEventListener("load", () => {
      const body = request.response as { id?: string; message?: string } | null;
      if (request.status >= OK && request.status < REDIRECT && body?.id)
        // The server shows a file once a note holds it; until then the draft shows the one picked.
        resolve({ id: body.id, url: URL.createObjectURL(file) });
      else reject(new Error(body?.message ?? copyPt.fileNotSent));
    });
    request.addEventListener("error", () => reject(new Error(copyPt.fileNotSent)));
    request.addEventListener("abort", () => reject(new Error(copyPt.fileNotSent)));
    signal.addEventListener("abort", () => request.abort(), { once: true });
    request.send(file);
  });
