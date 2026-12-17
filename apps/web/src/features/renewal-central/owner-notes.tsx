import { useCallback, useMemo, type ReactElement } from "react";

import {
  Notes,
  toastManager,
  type NoteDraft,
  type AttachmentFile,
  type Note,
  type NoteSubject,
  type NoteVersion,
} from "@lazuli/ui";

import type { RouterInputs, RouterOutputs } from "@lazuli/api";
import { formatMessage } from "../../i18n/format-message";
import copyPt from "../../i18n/pt";
import { trpc, type ClientError } from "~/lib/trpc";
import { offerUndo, useFailure } from "./commands";
import { useMemory } from "./memory";
import { riskLabel } from "./model";
import { uploadNoteFile } from "./note-upload";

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

const filesOf = (draft: NoteDraft): string[] =>
  draft.files.flatMap((file) => (file.storedId ? [file.storedId] : []));

const describeError = (error: Error): string | null =>
  (error as Error & Partial<Pick<ClientError, "data">>).data?.code === "CONFLICT"
    ? copyPt.renewalNoteChanged
    : null;

/** Writing, changing and erasing, each with its way back. Failures reject: the text stays. */
type Writing = {
  onAdd: (draft: NoteDraft) => Promise<void>;
  onEdit: (id: string, draft: NoteDraft) => Promise<void>;
  onRemove: (id: string) => void;
};
function useWriting(owner: Owner, rows: readonly Row[] | undefined): Writing {
  const utils = trpc.useUtils();
  const failure = useFailure();
  const refresh = (): void => {
    void utils.notes.invalidate();
    void utils.semesterOrganization.central.invalidate();
  };
  const create = trpc.notes.create.useMutation({ onSuccess: refresh });
  const edit = trpc.notes.edit.useMutation({ onSuccess: refresh });
  const remove = trpc.notes.remove.useMutation({ onSuccess: refresh });
  const restore = trpc.notes.restore.useMutation({ onSuccess: refresh });
  const versionOf = (id: string): number => rows?.find((row) => row.id === id)?.version ?? 0;
  return {
    onAdd: async (draft: NoteDraft): Promise<void> => {
      const note = await create.mutateAsync({
        owner,
        subject: draft.subject,
        body: draft.body,
        fileIds: filesOf(draft),
      });
      offerUndo(copyPt.renewalNoteSaved, () => {
        remove.mutateAsync(note).catch((error: Error) => failure(error));
      });
    },
    onEdit: async (id: string, draft: NoteDraft): Promise<void> => {
      await edit.mutateAsync({
        id,
        version: versionOf(id),
        subject: draft.subject,
        body: draft.body,
        fileIds: filesOf(draft),
      });
      toastManager.add({ title: copyPt.renewalNoteEdited, type: "job-success" });
    },
    onRemove: (id: string): void => {
      const target = { id, version: versionOf(id) };
      remove
        .mutateAsync(target)
        .then(() =>
          offerUndo(copyPt.renewalNoteErased, () => {
            restore.mutateAsync(target).catch((error: Error) => failure(error));
          }),
        )
        .catch((error: Error) => failure(error));
    },
  };
}

/** What was written about a person or a room, newest first, written and changed in place. */
export function OwnerNotes({ owner, title }: { owner: Owner; title: string }): ReactElement {
  const list = trpc.notes.list.useQuery(owner);
  const { drafts, edits } = useMemory();
  const key = JSON.stringify(owner);
  const writing = useWriting(owner, list.data);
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
  const shared = {
    loadVersions,
    notes,
    onRetry: list.isError ? () => void list.refetch() : undefined,
    subjects: [first, ...others] as const,
    title,
  };
  if (allowed.data?.length === 0) return <Notes {...shared} readOnly />;
  return (
    <Notes
      {...shared}
      {...writing}
      describeError={describeError}
      draft={drafts.get(key) ?? null}
      edits={edits}
      onDraft={(draft) => {
        if (draft && (draft.body.trim() || draft.files.length > 0)) drafts.set(key, draft);
        else drafts.delete(key);
      }}
      upload={uploadNoteFile}
    />
  );
}
