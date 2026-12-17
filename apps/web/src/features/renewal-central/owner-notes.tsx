import { useCallback, useMemo, type ReactElement } from "react";

import {
  Notes,
  type AttachmentFile,
  type Note,
  type NoteSubject,
  type NoteVersion,
} from "@lazuli/ui";

import type { RouterInputs, RouterOutputs } from "@lazuli/api";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { trpc } from "~/lib/trpc";
import { riskLabel } from "./model";

type Owner = RouterInputs["notes"]["list"];
type Row = RouterOutputs["notes"]["list"][number];
type StoredFile = Row["attachments"][number]["file"];

const fileOf = (file: StoredFile): AttachmentFile => ({
  id: file.id,
  storedId: file.id,
  name: file.fileName,
  size: file.byteLength,
  type: file.contentType,
  url: `/api/note-files/${file.id}?previa=1`,
  state: "ready",
});

/** Notes brought from the old record have no author. */
const signed = (person: { name: string } | null): string => person?.name ?? copyPt.renewalOldRecord;

function noteOf(row: Row): Note {
  return {
    id: row.id,
    author: signed(row.author),
    at: new Date(row.occurredAt ?? row.createdAt).toISOString(),
    body: row.body,
    subject: row.subject,
    files: row.attachments.map(({ file }) => fileOf(file)),
    editable: row.editable,
    ...(row.edited && {
      edited: {
        at: new Date(row.edited.at).toISOString(),
        by: row.edited.by ?? copyPt.renewalOldRecord,
      },
    }),
    ...(row.risk && {
      reference: row.risk.reason
        ? formatMessage(copyPt.renewalRiskBecause, riskLabel(row.risk.reason))
        : copyPt.atRisk,
    }),
  };
}

const GENERAL: NoteSubject = { id: "GENERAL", label: copyPt.renewalGeneralSubject };

/** What was written about a person or a room, newest first. Writing comes in the next step. */
export function OwnerNotes({ owner, title }: { owner: Owner; title: string }): ReactElement {
  const list = trpc.notes.list.useQuery(owner);
  const allowed = trpc.notes.subjects.useQuery(undefined, { staleTime: Number.POSITIVE_INFINITY });
  const { history } = trpc.useUtils().notes;
  const notes = useMemo(() => list.data?.map((row) => noteOf(row)), [list.data]);
  const [first = GENERAL, ...others] =
    allowed.data?.map(({ key, label }) => ({ id: key, label })) ?? [];
  const loadVersions = useCallback(
    async (id: string): Promise<NoteVersion[]> => {
      const [, ...older] = await history.fetch({ id }, { staleTime: 0 });
      return older.map((row) => ({
        author: signed(row.editor),
        at: new Date(row.createdAt).toISOString(),
        body: row.body,
        subject: row.subject,
        files: row.files.map((file) => fileOf(file)),
      }));
    },
    [history],
  );
  return (
    <Notes
      loadVersions={loadVersions}
      notes={notes}
      onRetry={list.isError ? () => void list.refetch() : undefined}
      readOnly
      subjects={[first, ...others]}
      title={title}
    />
  );
}
