import { useMemo, useState, type ReactElement } from "react";
import type { Meta, StoryObj } from "@storybook/nextjs";
import { expect, userEvent, waitFor, within } from "storybook/test";

import {
  NoteCount,
  Notes,
  ToastProvider,
  TooltipProvider,
  type Note,
  type NoteDraft,
  type NoteSubject,
  type NoteVersion,
} from "@lazuli/ui";

import { EVERY_STATE, FORM, PHOTO, pretendUpload } from "../support/uploads";

const ADMINISTRATION = "Administração";
const GENERAL: NoteSubject = {
  id: "general",
  label: "Geral",
  audience: [ADMINISTRATION, "Coordenação", "Secretaria"],
};
const SUBJECTS: readonly [NoteSubject, ...NoteSubject[]] = [
  GENERAL,
  { id: "teaching", label: "Pedagógico", audience: GENERAL.audience ?? [] },
  { id: "money", label: "Financeiro", audience: [ADMINISTRATION, "Coordenação"] },
  { id: "personal", label: "Pessoal", audience: [ADMINISTRATION] },
];
const ME = "Marina Costa";
const NOW = "2026-12-17T14:32:00-03:00";

const note = (id: string, rest: Partial<Note>): Note => ({
  id,
  author: ME,
  at: "2026-12-15T10:20:00-03:00",
  subject: "general",
  body: "",
  files: [],
  editable: true,
  ...rest,
});
const PRICE = note("price", {
  subject: "money",
  reference: "Risco: Achou caro",
  body: "A família achou o reajuste alto. Pediu para:\n\n- dividir a matrícula em **duas vezes**\n- responder até sexta",
  files: [PHOTO],
});
const PAIRS = note("pairs", {
  author: "Paulo Diniz",
  at: "2026-12-10T16:45:00-03:00",
  subject: "teaching",
  body: "Participa mais quando trabalha em dupla. Vale manter o grupo.",
  editable: false,
});
const CHANGED = note("changed", {
  at: "2026-11-28T09:05:00-03:00",
  edited: { at: "2026-12-02T15:40:00-03:00", by: "Paulo Diniz" },
  body: "Prefere contato por mensagem, *depois das 18h*.",
  files: [FORM],
});
const MOVING = note("moving", {
  at: "2026-11-12T14:10:00-03:00",
  subject: "personal",
  body: "A família está de mudança e pediu discrição.",
});
const VERSIONS: NoteVersion[] = [
  {
    author: ME,
    at: "2026-11-28T09:30:00-03:00",
    subject: "general",
    body: "Prefere contato por mensagem, *à tarde*.",
    files: [FORM],
  },
  {
    author: ME,
    at: "2026-11-28T09:05:00-03:00",
    subject: "teaching",
    body: "Prefere contato por mensagem.",
    files: [],
  },
];
const FOUR = [PRICE, PAIRS, CHANGED, MOVING];
const WRITTEN: NoteDraft = {
  body: "Ligou pedindo para trocar de horário.\n\n- pode às **terças**\n- não pode aos *sábados*",
  subject: "general",
  files: [],
};

type Args = { saving: "ok" | "slow" | "fails"; transfer: "ok" | "fails" | "stuck" };
type Setup = {
  start?: Note[];
  draft?: NoteDraft;
  state?: "loading" | "failed";
  subjects?: readonly [NoteSubject, ...NoteSubject[]];
  versions?: "ok" | "fails";
  readOnly?: boolean;
};
const wait = (time: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, time);
  });
const SLOW = 60_000;
const QUICK = 400;

function Demo({
  saving,
  transfer,
  start = [],
  draft,
  state,
  subjects = SUBJECTS,
  versions = "ok",
  readOnly = false,
}: Args & Setup): ReactElement {
  const [notes, setNotes] = useState(start);
  const [edits] = useState(() => new Map<string, NoteDraft>());
  const upload = useMemo(() => pretendUpload(transfer), [transfer]);
  const settle = async (): Promise<void> => {
    await wait(saving === "slow" ? SLOW : QUICK);
    if (saving === "fails") throw new Error("offline");
  };
  if (readOnly) return <Notes notes={notes} readOnly subjects={subjects} title="Anotações" />;
  return (
    <Notes
      draft={draft}
      edits={edits}
      loadVersions={async () => {
        await wait(QUICK);
        if (versions === "fails") throw new Error("offline");
        return VERSIONS;
      }}
      notes={state ? undefined : notes}
      onAdd={async (next) => {
        await settle();
        setNotes((all) => [{ ...next, ...note(`new-${all.length}`, next), at: NOW }, ...all]);
      }}
      onEdit={async (id, next) => {
        await settle();
        setNotes((all) =>
          all.map((item) =>
            item.id === id ? { ...item, ...next, edited: { at: NOW, by: ME } } : item,
          ),
        );
      }}
      onRemove={(id) => setNotes((all) => all.filter((item) => item.id !== id))}
      onRetry={state === "failed" ? () => {} : undefined}
      subjects={subjects}
      title="Anotações"
      upload={upload}
    />
  );
}

const meta = {
  title: "Patterns/Notes",
  tags: ["autodocs"],
  args: { saving: "ok", transfer: "ok" },
  argTypes: {
    saving: { control: "inline-radio", options: ["ok", "slow", "fails"] },
    transfer: { control: "inline-radio", options: ["ok", "fails", "stuck"] },
  },
  decorators: [
    (Story) => (
      <ToastProvider>
        <TooltipProvider delay={200}>
          <div className="w-full max-w-5xl self-start">
            <Story />
          </div>
        </TooltipProvider>
      </ToastProvider>
    ),
  ],
  parameters: {
    docs: {
      description: {
        component:
          "Notes about anything, written and read in place, each with its files. Data, permissions and storage come from outside: pass only what this person may see, and `editable` for what they may change. A note is the literal text that was typed; only bold, italic and lists get a shape. `readOnly` shows the same list with nothing to write, change or remove. Leaving the page loses nothing when `draft` and `edits` live outside it.",
      },
    },
  },
  render: (args) => <Demo {...args} />,
} satisfies Meta<Args>;
export default meta;
type Story = StoryObj<Args>;

const story = (setup: Setup, rest: Story = {}): Story => ({
  ...rest,
  render: (args) => <Demo {...args} {...setup} />,
});
const save: NonNullable<Story["play"]> = async ({ canvasElement }) => {
  await userEvent.click(await within(canvasElement).findByRole("button", { name: "Salvar" }));
};
const clickFirst = async (root: HTMLElement, name: string): Promise<void> => {
  const [button] = await within(root).findAllByRole("button", { name });
  if (button) await userEvent.click(button);
};

export const Playground: Story = story({ start: FOUR });
export const PreviousVersions: Story = story(
  { start: [CHANGED, PRICE] },
  {
    play: async ({ canvasElement }) => {
      await clickFirst(canvasElement, "editada");
      await expect(
        await within(canvasElement).findByRole("list", { name: "Versões anteriores" }),
      ).toBeVisible();
    },
  },
);
export const VersionsFailed: Story = story(
  { start: [CHANGED], versions: "fails" },
  { play: ({ canvasElement }) => clickFirst(canvasElement, "editada") },
);
export const Empty: Story = story({});
export const Loading: Story = story({ state: "loading" });
export const DidNotLoad: Story = story({ state: "failed" });
export const Writing: Story = story({ draft: WRITTEN });
export const Saving: Story = story(
  { draft: WRITTEN },
  { args: { saving: "slow", transfer: "ok" }, play: save },
);
export const DidNotSave: Story = story(
  { draft: WRITTEN },
  {
    args: { saving: "fails", transfer: "ok" },
    play: async (context) => {
      await save(context);
      await expect(await within(context.canvasElement).findByText("Não salvou")).toBeVisible();
    },
  },
);
export const Files: Story = story(
  { draft: { ...WRITTEN, body: "Segue o que a família mandou.", files: EVERY_STATE } },
  { args: { saving: "ok", transfer: "stuck" } },
);
/** Without other subjects there is nothing to choose or to filter. */
export const OneSubject: Story = story({ start: [CHANGED], subjects: [GENERAL] });
export const ReadOnly: Story = story(
  { start: FOUR, readOnly: true },
  {
    play: async ({ canvasElement }) => {
      await expect(within(canvasElement).queryByRole("button", { name: "Anotar" })).toBeNull();
    },
  },
);
export const Many: Story = story({
  start: Array.from({ length: 24 }, (_unused, index) => ({
    ...(index % 2 ? PAIRS : PRICE),
    id: `many-${index}`,
  })),
});
/** Opening a note to more people says so in the editor, before it is saved. */
export const OpensToMorePeople: Story = story(
  { start: [MOVING] },
  {
    play: async ({ canvasElement }) => {
      const canvas = within(canvasElement);
      await clickFirst(canvasElement, "Editar anotação");
      await userEvent.click(await canvas.findByRole("combobox"));
      await userEvent.click(await within(document.body).findByRole("option", { name: "Geral" }));
      await expect(await canvas.findByText(/inclusive as versões/u)).toBeVisible();
    },
  },
);
/** Closing never asks first: the text comes back with one click. */
export const DiscardedAndBack: Story = story(
  { start: [CHANGED], draft: WRITTEN },
  {
    play: async ({ canvasElement }) => {
      const canvas = within(canvasElement);
      await userEvent.click(await canvas.findByRole("textbox"));
      await userEvent.keyboard(" E mais.");
      await userEvent.click(canvas.getByRole("button", { name: "Cancelar" }));
      await userEvent.click(await within(document.body).findByRole("button", { name: "Desfazer" }));
      await waitFor(() => expect(canvas.getByRole("textbox")).toHaveTextContent("E mais."));
    },
  },
);
export const CountInAList: Story = {
  render: () => (
    <div className="flex items-center gap-4 rounded-lg bg-card p-4 text-control">
      Ana Beatriz <NoteCount count={3} latest={PRICE} />
      Caio Fernandes <NoteCount count={1} />
    </div>
  ),
};
