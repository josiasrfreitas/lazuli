import type { AttachmentFile } from "../attachments/model";

/** What a note is about. The caller passes only the subjects this person may use. */
export type NoteSubject = {
  id: string;
  label: string;
  /** Who sees a note with this subject, in words. Shown on hover and when it opens to more people. */
  audience?: readonly string[];
};

export type NoteDraft = {
  /** The literal text that was typed; `text.ts` says what little of it gets a shape. */
  body: string;
  subject: string;
  files: AttachmentFile[];
  /** What the note explains somewhere else, in words. Unlinking it keeps the note. */
  reference?: string;
};
export type Note = NoteDraft & {
  id: string;
  author: string;
  /** ISO 8601, with its offset. */
  at: string;
  /** The last change, when there was one. */
  edited?: { at: string; by: string };
  /** Whether this person may change it. The server decides. */
  editable: boolean;
};
/** How a note was before a change. Who sees the note sees these: its subject rules them too. */
export type NoteVersion = Pick<Note, "author" | "at" | "body" | "subject" | "files">;

export const MAX_NOTE_LETTERS = 20_000;

export const draftOf = ({ body, subject, files, reference }: Note): NoteDraft => ({
  body,
  subject,
  files,
  ...(reference ? { reference } : {}),
});

const sameFiles = (one: readonly AttachmentFile[], other: readonly AttachmentFile[]): boolean =>
  one.length === other.length && one.every((file, index) => file.id === other.at(index)?.id);

export const sameDraft = (one: NoteDraft, other: NoteDraft): boolean =>
  one.body === other.body &&
  one.subject === other.subject &&
  one.reference === other.reference &&
  sameFiles(one.files, other.files);

/** Whether closing the editor would lose something someone wrote or attached. */
export const losesWork = (initial: NoteDraft, draft: NoteDraft): boolean =>
  initial.body !== draft.body || !sameFiles(initial.files, draft.files);

/** Who starts to see a note, older versions included, when its subject changes. */
export function newcomers(
  subjects: readonly NoteSubject[],
  { from, to }: { from: string; to: string },
): string[] {
  const audience = (id: string): readonly string[] =>
    subjects.find((subject) => subject.id === id)?.audience ?? [];
  const before = new Set(audience(from));
  return audience(to).filter((name) => !before.has(name));
}

const DAY = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "2-digit",
  timeZone: "America/Sao_Paulo",
});
const FULL = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "America/Sao_Paulo",
});
export const moment = (at: string): string => FULL.format(new Date(at)).replace(",", "");
export const dayMonth = (at: string): string => DAY.format(new Date(at));
