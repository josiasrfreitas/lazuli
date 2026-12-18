"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type DragEvent,
  type ReactElement,
} from "react";

import { EditorContent, useEditor, useEditorState, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Bold, Eye, Italic, List, X } from "lucide-react";

import copyPt from "../../i18n/pt.json";
import { cn } from "../../lib/utils";
import { AttachButton, AttachmentEditor } from "../attachments";
import type { AttachmentLimits } from "../attachments/model";
import {
  useAttachments,
  type Attachments,
  type AttachmentUpload,
} from "../attachments/use-attachments";
import { Badge } from "../badge";
import { Button } from "../button";
import { IconAction } from "../icon-action";
import { losesWork, MAX_NOTE_LETTERS, newcomers, type NoteDraft, type NoteSubject } from "./model";
import { SubjectSelect } from "./subject";
import { fromDocument, fromWhatsApp, toDocument } from "./text";

/** Bold, italic and lists. Every other extension could change what was typed. */
const WRITING = StarterKit.configure({
  blockquote: false,
  code: false,
  codeBlock: false,
  hardBreak: false,
  heading: false,
  horizontalRule: false,
  link: false,
  strike: false,
  trailingNode: false,
  underline: false,
});

const FORMATS = [
  {
    id: "bold",
    label: copyPt.noteBold,
    keys: "Ctrl+B",
    Icon: Bold,
    run: (editor: Editor) => editor.chain().focus().toggleBold().run(),
  },
  {
    id: "italic",
    label: copyPt.noteItalic,
    keys: "Ctrl+I",
    Icon: Italic,
    run: (editor: Editor) => editor.chain().focus().toggleItalic().run(),
  },
  {
    id: "bulletList",
    label: copyPt.noteList,
    keys: "Ctrl+Shift+8",
    Icon: List,
    run: (editor: Editor) => editor.chain().focus().toggleBulletList().run(),
  },
] as const;

function Formats({ editor }: { editor: Editor }): ReactElement {
  const active = useEditorState({
    editor,
    selector: ({ editor: current }) => ({
      bold: current.isActive("bold"),
      italic: current.isActive("italic"),
      bulletList: current.isActive("bulletList"),
    }),
  });
  return (
    <div aria-label={copyPt.textFormat} className="flex gap-1" role="group">
      {FORMATS.map(({ id, label, keys, Icon, run }) => (
        <IconAction
          aria-pressed={active[id]}
          hint={
            <>
              {label} ({keys})
            </>
          }
          icon={<Icon aria-hidden="true" />}
          key={id}
          label={label}
          onClick={() => run(editor)}
          onMouseDown={(event) => event.preventDefault()}
        />
      ))}
    </div>
  );
}

/** Says, before it is saved, that more people will read it. */
function Opened({ names }: { names: string[] }): ReactElement | null {
  if (names.length === 0) return null;
  return (
    <p
      className="lz-arrive flex items-center gap-2 text-control text-warning"
      key={names.join(",")}
      role="status"
    >
      <Eye aria-hidden="true" className="size-4 shrink-0" />
      {names.join(" e ")} {names.length === 1 ? "passa" : "passam"} a ver,{" "}
      {copyPt.olderVersionsIncluded}
    </p>
  );
}

function Reference({
  children,
  onUnlink,
}: {
  children: string | undefined;
  onUnlink: () => void;
}): ReactElement | null {
  if (!children) return null;
  return (
    <div className="flex items-center gap-1">
      <Badge variant="warning">{children}</Badge>
      <IconAction
        hint={copyPt.unlinkNote}
        icon={<X aria-hidden="true" />}
        label={`Desligar de ${children}`}
        onClick={onUnlink}
      />
    </div>
  );
}

type Live = { add: (files: File[]) => void; save: () => void };

/** The editor with its text as we keep it. What the keys and the paste call is always the latest. */
function useNoteText(
  start: string,
  { focus, live }: { focus: boolean; live: { current: Live } },
): { editor: Editor | null; body: string } {
  const [body, setBody] = useState(start);
  const current = useRef<Editor | null>(null);
  const editor = useEditor({
    extensions: [WRITING],
    content: toDocument(start),
    autofocus: focus ? "end" : false,
    immediatelyRender: false,
    onUpdate: ({ editor: changed }) => setBody(fromDocument(changed.getJSON())),
    editorProps: {
      attributes: { "aria-label": copyPt.noteText, "aria-multiline": "true", role: "textbox" },
      handleKeyDown: (_view, event) => {
        if (event.key !== "Enter" || !(event.ctrlKey || event.metaKey)) return false;
        live.current.save();
        return true;
      },
      handlePaste: (_view, event) => {
        const data = event.clipboardData;
        if (!data) return false;
        if (data.files.length > 0) {
          live.current.add([...data.files]);
          return true;
        }
        const text = data.getData("text/plain");
        if (!text || data.getData("text/html")) return false;
        current.current?.commands.insertContent(toDocument(fromWhatsApp(text)).content ?? []);
        return true;
      },
      // Files are taken by the box around the text.
      handleDrop: (_view, event) => (event.dataTransfer?.files.length ?? 0) > 0,
    },
  });
  useEffect(() => {
    current.current = editor;
  });
  return { editor, body };
}

const hasFiles = (event: DragEvent): boolean => event.dataTransfer.types.includes("Files");

type FileDrop = Required<Pick<ComponentProps<"div">, "onDragLeave" | "onDragOver" | "onDrop">>;
function useDrop(add: (files: File[]) => void): { over: boolean; handlers: FileDrop } {
  const [over, setOver] = useState(false);
  return {
    over,
    handlers: {
      onDragLeave: (event) => {
        const next = event.relatedTarget;
        if (!(next instanceof Node && event.currentTarget.contains(next))) setOver(false);
      },
      onDragOver: (event) => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        setOver(true);
      },
      onDrop: (event) => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        setOver(false);
        add([...event.dataTransfer.files]);
      },
    },
  };
}

export type NoteEditorProps = {
  initial: NoteDraft;
  /** What was already written over it, when a draft comes back. */
  start?: NoteDraft | undefined;
  /** The note exists already, so it has older versions that follow its subject. */
  saved?: boolean;
  /** Off when a kept draft comes back with the page, so it does not pull the page to itself. */
  focus?: boolean;
  subjects: readonly NoteSubject[];
  limits: AttachmentLimits;
  upload: AttachmentUpload;
  onDraft?: ((draft: NoteDraft) => void) | undefined;
  onSave: (draft: NoteDraft) => Promise<void>;
  /** Gives back what was written, or null when nothing would be lost. */
  onCancel: (lost: NoteDraft | null) => void;
  describeError?: ((error: Error) => string | null) | undefined;
};

type Step = "writing" | "saving" | "failed";
const SAVE_LABELS: Record<Step, string> = {
  writing: copyPt.save,
  saving: copyPt.savingNote,
  failed: copyPt.tryAgain,
};

const complete = ({ body, files }: NoteDraft): boolean =>
  body.trim() !== "" &&
  body.length <= MAX_NOTE_LETTERS &&
  files.every((file) => file.state === "ready");

type NoteForm = {
  editor: Editor | null;
  draft: NoteDraft;
  attached: Omit<Attachments, "files">;
  step: Step;
  problem: string;
  ready: boolean;
  setSubject: (subject: string) => void;
  unlink: () => void;
  save: () => Promise<void>;
};

function useNoteForm(props: NoteEditorProps): NoteForm {
  const { initial, start = initial, focus = true, limits, upload } = props;
  const { onDraft, onSave, describeError } = props;
  const [subject, setSubject] = useState(start.subject);
  const [reference, setReference] = useState(start.reference);
  const [step, setStep] = useState<Step>("writing");
  const [problem, setProblem] = useState("");
  const { files, ...attached } = useAttachments(start.files, { upload, limits });
  const live = useRef<Live>({ add: attached.add, save: () => {} });
  const { editor, body } = useNoteText(start.body, { focus, live });
  const draft = useMemo<NoteDraft>(
    () => ({ body, subject, files, ...(reference ? { reference } : {}) }),
    [body, files, reference, subject],
  );
  const ready = step !== "saving" && complete(draft);
  const save = async (): Promise<void> => {
    if (!ready) return;
    setStep("saving");
    try {
      await onSave(draft);
    } catch (error) {
      setProblem((error instanceof Error && describeError?.(error)) || copyPt.noteNotSaved);
      setStep("failed");
    }
  };
  useEffect(() => {
    live.current = { add: attached.add, save: () => void save() };
  });
  useEffect(() => {
    onDraft?.(draft);
  }, [draft, onDraft]);
  useEffect(() => {
    editor?.setEditable(step !== "saving");
  }, [editor, step]);
  const unlink = (): void => setReference(undefined);
  return { editor, draft, attached, step, problem, ready, setSubject, unlink, save };
}

function Decision({ form, onCancel }: { form: NoteForm; onCancel: () => void }): ReactElement {
  const { step, problem, ready, save } = form;
  return (
    <div className="ml-auto flex items-center gap-2">
      {step === "failed" && (
        <span className="lz-arrive text-caption text-destructive" role="alert">
          {problem}
        </span>
      )}
      <Button disabled={step === "saving"} onClick={onCancel} size="sm" variant="ghost">
        {copyPt.cancel}
      </Button>
      <Button
        className="min-w-20"
        disabled={!ready}
        onClick={() => void save()}
        size="sm"
        title="Ctrl+Enter"
      >
        {SAVE_LABELS[step]}
      </Button>
    </div>
  );
}

/** Written in place, never in a dialog. The draft leaves by `onDraft` at every change. */
export default function NoteEditor(props: NoteEditorProps): ReactElement {
  const { initial, saved = false, subjects, limits, onCancel } = props;
  const form = useNoteForm(props);
  const { editor, draft, attached } = form;
  const drop = useDrop(attached.add);
  if (!editor) return <div aria-busy="true" className="h-40 rounded-lg border border-input" />;
  const change = { from: initial.subject, to: draft.subject };
  return (
    <div
      {...drop.handlers}
      className={cn(
        "lz-arrive grid grid-cols-1 gap-3 rounded-lg border border-input bg-card p-3 transition-colors duration-fast focus-within:border-ring",
        drop.over && "border-ring bg-accent",
      )}
      data-slot="note-editor"
    >
      <EditorContent className="lz-note-prose px-1 text-body" editor={editor} />
      <Reference onUnlink={form.unlink}>{draft.reference}</Reference>
      <Opened names={saved ? newcomers(subjects, change) : []} />
      {draft.body.length > MAX_NOTE_LETTERS && (
        <p className="text-control text-destructive" role="alert">
          Passou de {MAX_NOTE_LETTERS.toLocaleString("pt-BR")} letras
        </p>
      )}
      <AttachmentEditor files={draft.files} remove={attached.remove} retry={attached.retry} />
      <div className="flex flex-wrap items-center gap-2">
        <Formats editor={editor} />
        <AttachButton accept={limits.accept} onFiles={attached.add} />
        {subjects.length > 1 && (
          <SubjectSelect onChange={form.setSubject} subjects={subjects} value={draft.subject} />
        )}
        <Decision form={form} onCancel={() => onCancel(losesWork(initial, draft) ? draft : null)} />
      </div>
    </div>
  );
}
