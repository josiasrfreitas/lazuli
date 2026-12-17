"use client";

import { lazy, Suspense, useRef, useState, type ReactElement, type ReactNode } from "react";

import { MessageSquare, NotebookPen, Pencil, Trash2 } from "lucide-react";

import copyPt from "../../i18n/pt.json";
import { AttachmentList } from "../attachments";
import { DOCUMENT_LIMITS, type AttachmentLimits } from "../attachments/model";
import type { AttachmentUpload } from "../attachments/use-attachments";
import { Badge } from "../badge";
import { Button } from "../button";
import { EmptyState } from "../empty-state";
import { IconAction } from "../icon-action";
import { InlineSkeleton } from "../inline-skeleton";
import { SegmentedControl, SegmentedControlItem } from "../segmented-control";
import { Timeline, type TimelineItem } from "../timeline";
import { toastManager } from "../toast";
import { NoteBody } from "./body";
import type { NoteEditorProps } from "./editor";
import {
  draftOf,
  moment,
  sameDraft,
  type Note,
  type NoteDraft,
  type NoteSubject,
  type NoteVersion,
} from "./model";
import { SubjectBadge } from "./subject";
import { NoteVersions } from "./versions";

/** The editor is most of the weight, and most people only read. */
const importEditor = (): Promise<typeof import("./editor")> => import("./editor");
const NoteEditor = lazy(importEditor);
const preload = (): void => void importEditor();

const PAGE = 10;
const UNDO_TIME = 8000;
const ALL = "all-subjects";

type ReadingProps = {
  title: string;
  /** Undefined while they load. Newest first, and only what this person may see. */
  notes: readonly Note[] | undefined;
  /** What this person may write about, the usual one first. */
  subjects: readonly [NoteSubject, ...NoteSubject[]];
  /** They could not be loaded: says so and offers to try again. */
  onRetry?: (() => void) | undefined;
  /** Older versions of a note, the latest first. Without it, "editada" is only a word. */
  loadVersions?: ((id: string) => Promise<readonly NoteVersion[]>) | undefined;
};

type WritingProps = {
  upload: AttachmentUpload;
  limits?: AttachmentLimits;
  onAdd: (draft: NoteDraft) => Promise<void>;
  onEdit: (id: string, draft: NoteDraft) => Promise<void>;
  /** The caller removes it and offers to undo. */
  onRemove: (id: string) => void;
  /** A note being written. Give one kept outside the page and leaving it loses nothing. */
  draft?: NoteDraft | null | undefined;
  onDraft?: ((draft: NoteDraft | null) => void) | undefined;
  /** Unsaved changes by note, for the same reason. */
  edits?: Map<string, NoteDraft> | undefined;
  /** Words for a failure that is worth telling apart, such as someone else's change. */
  describeError?: ((error: Error) => string | null) | undefined;
};

type FullProps = ReadingProps & WritingProps & { readOnly?: boolean };
/** `readOnly` shows the same list with nothing to write, change or remove. */
export type NotesProps = ReadingProps &
  ((WritingProps & { readOnly?: false }) | { readOnly: true });

const nothing = (): Promise<never> => Promise.reject(new Error("These notes are read only"));
const CLOSED: WritingProps = {
  upload: nothing,
  onAdd: nothing,
  onEdit: nothing,
  onRemove: () => {
    // Nothing to remove while reading.
  },
};

/** Closing never asks first: what was written comes back with one click. */
function offerBack(lost: NoteDraft | null, reopen: (lost: NoteDraft) => void): void {
  if (!lost) return;
  toastManager.add({
    title: copyPt.textDiscarded,
    timeout: UNDO_TIME,
    actionProps: { children: copyPt.undo, onClick: () => reopen(lost) },
  });
}

function Line({
  title,
  time,
  children,
}: {
  title: ReactNode;
  time?: ReactNode;
  children?: ReactNode;
}): ReactElement {
  return (
    <span className="flex min-h-8 flex-wrap items-center gap-x-3">
      <span className="min-w-32 flex-1">{title}</span>
      {time && (
        <span className="shrink-0 text-caption font-normal tabular-nums text-muted-foreground">
          {time}
        </span>
      )}
      {children}
    </span>
  );
}

/** When it was written; the word that says it changed is the way to what it said before. */
function Time({
  note,
  open,
  onToggle,
}: {
  note: Note;
  open: boolean;
  onToggle: (() => void) | undefined;
}): ReactElement {
  const { edited } = note;
  return (
    <>
      <time dateTime={note.at}>{moment(note.at)}</time>
      {edited && ", "}
      {edited && !onToggle && <span title={moment(edited.at)}>{copyPt.noteEdited}</span>}
      {edited && onToggle && (
        <Button
          aria-controls={`versions-${note.id}`}
          aria-expanded={open}
          className="min-h-0 text-caption font-normal text-muted-foreground underline"
          onClick={onToggle}
          size="inline"
          title={`${edited.by}, ${moment(edited.at)}`}
          variant="text"
        >
          {copyPt.noteEdited}
        </Button>
      )}
    </>
  );
}

function SavedNote({
  note,
  subject,
  children,
}: {
  note: Note;
  /** Only when it tells something. */
  subject: NoteSubject | undefined;
  children: ReactNode;
}): ReactElement {
  return (
    <div className="grid grid-cols-1 gap-3 text-body">
      <NoteBody body={note.body} />
      <AttachmentList files={note.files} />
      {(note.reference || subject) && (
        <div className="flex flex-wrap items-center gap-2">
          {note.reference && <Badge variant="warning">{note.reference}</Badge>}
          {subject && <SubjectBadge subject={subject} />}
        </div>
      )}
      {children}
    </div>
  );
}

const LOADING: TimelineItem[] = ["a", "b", "c"].map((id) => ({
  id,
  title: <Line title={<InlineSkeleton className="w-48" />} />,
}));

const toggled = (ids: readonly string[], id: string): readonly string[] =>
  ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id];

type Editing = {
  has: (id: string) => boolean;
  /** Opened by a click here, unlike the ones that came back with the page. */
  clicked: (id: string) => boolean;
  kept: (id: string) => NoteDraft | undefined;
  open: (id: string) => void;
  close: (id: string) => void;
  keep: (note: Note, draft: NoteDraft) => void;
  bring: (id: string, draft: NoteDraft) => void;
};
function useEditing(outside: Map<string, NoteDraft> | undefined): Editing {
  const [own] = useState(() => new Map<string, NoteDraft>());
  const edits = outside ?? own;
  const [ids, setIds] = useState<readonly string[]>(() => [...edits.keys()]);
  const [clicked, setClicked] = useState<readonly string[]>([]);
  const open = (id: string): void => {
    setClicked((all) => [...all, id]);
    setIds((all) => [...all.filter((item) => item !== id), id]);
  };
  return {
    has: (id) => ids.includes(id),
    clicked: (id) => clicked.includes(id),
    kept: (id) => edits.get(id),
    open,
    close: (id) => {
      edits.delete(id);
      setIds((all) => all.filter((item) => item !== id));
    },
    keep: (note, draft) => {
      if (sameDraft(note, draft)) edits.delete(note.id);
      else edits.set(note.id, draft);
    },
    bring: (id, draft) => {
      edits.set(id, draft);
      open(id);
    },
  };
}

type Filter = { value: string; used: NoteSubject[]; set: (id: string) => void };
function useSubjectFilter(
  notes: readonly Note[],
  subjects: readonly NoteSubject[],
): Filter & { items: readonly Note[] } {
  const [chosen, setChosen] = useState(ALL);
  const used = subjects.filter(({ id }) => notes.some((note) => note.subject === id));
  // The last note of a subject may leave while it is the filter.
  const value = used.some(({ id }) => id === chosen) ? chosen : ALL;
  const items = value === ALL ? notes : notes.filter((note) => note.subject === value);
  return { value, used, set: setChosen, items };
}

function SubjectFilter({ filter }: { filter: Filter }): ReactElement | null {
  if (filter.used.length < 2) return null;
  return (
    <div className="max-w-full overflow-x-auto rounded-full">
      <SegmentedControl
        aria-label={copyPt.subject}
        className="w-max max-w-none"
        onValueChange={(next) => filter.set(next || ALL)}
        size="sm"
        value={filter.value}
      >
        <SegmentedControlItem value={ALL}>{copyPt.all}</SegmentedControlItem>
        {filter.used.map(({ id, label }) => (
          <SegmentedControlItem key={id} value={id}>
            {label}
          </SegmentedControlItem>
        ))}
      </SegmentedControl>
    </div>
  );
}

/** What fills the place of the list when there is none. */
function NoNotes({ onRetry }: { onRetry: (() => void) | undefined }): ReactElement {
  if (!onRetry)
    return <EmptyState className="py-4" icon={<NotebookPen />} title={copyPt.noNotesYet} />;
  return (
    <EmptyState
      action={
        <Button onClick={onRetry} size="sm" variant="secondary">
          {copyPt.tryAgain}
        </Button>
      }
      className="py-4"
      icon={<NotebookPen />}
      title={copyPt.notesDidNotLoad}
    />
  );
}

type Model = {
  props: FullProps;
  filter: ReturnType<typeof useSubjectFilter>;
  editing: Editing;
  composer: Composer;
  loading: boolean;
  /** The editor had the focus and is gone: it goes back to the button that opened it. */
  focusOn: (button: string) => void;
};

const sharedOf = ({
  subjects,
  limits = DOCUMENT_LIMITS,
  upload,
  describeError,
}: FullProps): Pick<NoteEditorProps, "subjects" | "limits" | "upload" | "describeError"> => ({
  subjects,
  limits,
  upload,
  describeError,
});

type Composer = {
  open: boolean;
  start: NoteDraft | null;
  /** With a text that comes back, or from nothing. */
  begin: (draft: NoteDraft | null) => void;
  end: () => void;
};
function useComposer({ draft = null, onDraft }: FullProps): Composer {
  const [open, setOpen] = useState(draft !== null);
  const [start, setStart] = useState<NoteDraft | null>(draft);
  return {
    open,
    start,
    begin: (next) => {
      setStart(next);
      setOpen(true);
    },
    end: () => {
      setOpen(false);
      onDraft?.(null);
    },
  };
}

function NewNote({ model: { props, composer, focusOn } }: { model: Model }): ReactElement {
  return (
    <Suspense fallback={<EditorFallback />}>
      <NoteEditor
        {...sharedOf(props)}
        initial={{ body: "", subject: props.subjects[0].id, files: [] }}
        onCancel={(lost) => {
          composer.end();
          focusOn("add");
          offerBack(lost, composer.begin);
        }}
        onDraft={props.onDraft}
        onSave={async (next) => {
          await props.onAdd(next);
          composer.end();
          focusOn("add");
        }}
        start={composer.start ?? undefined}
      />
    </Suspense>
  );
}

function ChangedNote({
  note,
  model: { props, editing, focusOn },
}: {
  note: Note;
  model: Model;
}): ReactElement {
  return (
    <Suspense fallback={<EditorFallback />}>
      <NoteEditor
        {...sharedOf(props)}
        focus={editing.clicked(note.id)}
        initial={draftOf(note)}
        onCancel={(lost) => {
          editing.close(note.id);
          focusOn(note.id);
          offerBack(lost, (back) => editing.bring(note.id, back));
        }}
        onDraft={(next) => editing.keep(note, next)}
        onSave={async (next) => {
          if (!sameDraft(note, next)) await props.onEdit(note.id, next);
          editing.close(note.id);
          focusOn(note.id);
        }}
        saved
        start={editing.kept(note.id)}
      />
    </Suspense>
  );
}

function NoteActions({
  id,
  onEdit,
  onRemove,
}: {
  id: string;
  onEdit: () => void;
  onRemove: () => void;
}): ReactElement {
  return (
    <span className="-mr-2 ml-auto flex">
      <IconAction
        data-note-focus={id}
        hint={copyPt.edit}
        icon={<Pencil aria-hidden="true" />}
        label={copyPt.editNote}
        onClick={onEdit}
        onFocus={preload}
        onPointerEnter={preload}
      />
      <IconAction
        hint={copyPt.eraseAction}
        icon={<Trash2 aria-hidden="true" />}
        label={copyPt.deleteNote}
        onClick={onRemove}
      />
    </span>
  );
}

/** One note as an item of the timeline, being read or being changed. */
function noteItem(
  note: Note,
  { model, open, onToggle }: { model: Model; open: boolean; onToggle: () => void },
): TimelineItem {
  const { props, filter, editing } = model;
  const { subjects, loadVersions, onRemove } = props;
  const inEdit = editing.has(note.id);
  const telling = filter.used.length > 1 || note.subject !== subjects[0].id;
  return {
    id: note.id,
    icon: <MessageSquare />,
    title: (
      <Line
        time={<Time note={note} onToggle={loadVersions && onToggle} open={open} />}
        title={<span translate="no">{note.author}</span>}
      >
        {note.editable && !inEdit && !props.readOnly && (
          <NoteActions
            id={note.id}
            onEdit={() => editing.open(note.id)}
            onRemove={() => onRemove(note.id)}
          />
        )}
      </Line>
    ),
    children: inEdit ? (
      <ChangedNote model={model} note={note} />
    ) : (
      <SavedNote
        note={note}
        subject={telling ? subjects.find(({ id }) => id === note.subject) : undefined}
      >
        {open && loadVersions && (
          <NoteVersions load={loadVersions} note={note} subjects={subjects} />
        )}
      </SavedNote>
    ),
  };
}

function NoteList({ model }: { model: Model }): ReactElement {
  const { props, filter, editing, composer, loading } = model;
  const [history, setHistory] = useState<readonly string[]>([]);
  const [shown, setShown] = useState(PAGE);
  // A change that came back is never hidden behind "Mais".
  const size = Math.max(shown, filter.items.findLastIndex(({ id }) => editing.has(id)) + 1);
  const left = filter.items.length - size;
  const items = filter.items.slice(0, size).map((note) =>
    noteItem(note, {
      model,
      open: history.includes(note.id),
      onToggle: () => setHistory((ids) => toggled(ids, note.id)),
    }),
  );
  return (
    <div>
      <Timeline
        emptyState={composer.open && !props.onRetry ? null : <NoNotes onRetry={props.onRetry} />}
        groups={[{ id: "notes", label: "", items: loading ? LOADING : items }]}
      />
      {left > 0 && (
        <Button
          className="mt-3"
          onClick={() => setShown(size + PAGE)}
          size="sm"
          variant="secondary"
        >
          Mais {Math.min(PAGE, left)}
        </Button>
      )}
    </div>
  );
}

/**
 * Notes of one owner, written and read in place, each with its files. Data, permissions and
 * storage come from outside: nothing here knows whose notes they are.
 */
export function Notes(given: NotesProps): ReactElement {
  const props: FullProps = given.readOnly ? { ...given, ...CLOSED } : given;
  const { title, notes, subjects, onRetry } = props;
  const composer = useComposer(props);
  const editing = useEditing(props.edits);
  const filter = useSubjectFilter(notes ?? [], subjects);
  const loading = notes === undefined && !onRetry;
  const root = useRef<HTMLElement>(null);
  const focusOn = (button: string): void => {
    requestAnimationFrame(() => {
      const buttons = root.current?.querySelectorAll<HTMLElement>("[data-note-focus]") ?? [];
      if (document.activeElement !== document.body) return;
      [...buttons].find((item) => item.dataset.noteFocus === button)?.focus();
    });
  };
  const model = { props, filter, editing, composer, loading, focusOn };
  return (
    <section
      aria-label={title}
      className="grid grid-cols-1 gap-4 rounded-lg bg-card p-4"
      data-slot="notes"
      ref={root}
    >
      <div className="flex min-h-8 flex-wrap items-center gap-3">
        <h2 className="text-h3 font-semibold">{title}</h2>
        <SubjectFilter filter={filter} />
        {!composer.open && !props.readOnly && (
          <Button
            className="ml-auto"
            data-note-focus="add"
            disabled={loading}
            onClick={() => composer.begin(null)}
            onFocus={preload}
            onPointerEnter={preload}
            size="sm"
            variant="secondary"
          >
            {copyPt.addNote}
          </Button>
        )}
      </div>
      {composer.open && !loading && <NewNote model={model} />}
      <NoteList model={model} />
    </section>
  );
}

/** Holds the place of the editor while its code arrives. */
function EditorFallback(): ReactElement {
  return <div aria-busy="true" className="h-40 rounded-lg border border-input" />;
}
