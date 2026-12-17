import { useMemo, type ReactElement } from "react";
import type { Meta, StoryObj } from "@storybook/nextjs";
import { expect, userEvent, waitFor, within } from "storybook/test";

import {
  AttachButton,
  AttachmentEditor,
  AttachmentList,
  DOCUMENT_LIMITS,
  useAttachments,
  type AttachmentFile,
} from "@lazuli/ui";

import { EVERY_STATE, FORM, PHOTO, pretendUpload } from "../support/uploads";

type Args = { transfer: "ok" | "fails" | "stuck" };

function Writing({ transfer, start }: Args & { start: AttachmentFile[] }): ReactElement {
  const upload = useMemo(() => pretendUpload(transfer), [transfer]);
  const { files, add, remove, retry } = useAttachments(start, { upload, limits: DOCUMENT_LIMITS });
  return (
    <div className="grid w-full max-w-2xl justify-items-start gap-3 rounded-lg bg-card p-4">
      <AttachmentEditor files={files} remove={remove} retry={retry} />
      <AttachButton accept={DOCUMENT_LIMITS.accept} onFiles={add} />
    </div>
  );
}

const meta = {
  title: "Components/Attachments",
  tags: ["autodocs"],
  args: { transfer: "ok" },
  argTypes: { transfer: { control: "inline-radio", options: ["ok", "fails", "stuck"] } },
  render: (args) => <Writing {...args} start={[]} />,
  parameters: {
    docs: {
      description: {
        component:
          "Files attached to something else, such as a note. `useAttachments` takes chosen, dropped and pasted files in one place, checks each one on its own, sends it, and lets a failed one try again. `AttachmentEditor` shows them while they are written; `AttachmentList` opens the ones already kept. Storage comes from outside as `upload`, which must stop when its signal is aborted.",
      },
    },
  },
} satisfies Meta<Args>;
export default meta;
type Story = StoryObj<Args>;

export const Playground: Story = {};
export const EveryState: Story = {
  args: { transfer: "stuck" },
  render: (args) => <Writing {...args} start={EVERY_STATE} />,
};
/** One bad file never holds the others back. */
export const EachFileAnswersForItself: Story = {
  args: { transfer: "fails" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const input = canvasElement.querySelector<HTMLInputElement>("input[type=file]");
    if (!input) throw new Error("no picker");
    await userEvent.upload(
      input,
      [
        new File(["x"], "contrato.pdf", { type: "application/pdf" }),
        new File(["x"], "audio.mp3", { type: "audio/mpeg" }),
      ],
      { applyAccept: false },
    );
    await expect(await canvas.findByText("Só PDF, JPG ou PNG")).toBeVisible();
    await userEvent.click(
      await canvas.findByRole("button", { name: "Tentar de novo" }, { timeout: 3000 }),
    );
    await waitFor(() => expect(canvas.getByText("1 B")).toBeVisible(), { timeout: 3000 });
  },
};
export const Kept: Story = {
  render: () => (
    <div className="rounded-lg bg-card p-4">
      <AttachmentList files={[PHOTO, FORM]} />
    </div>
  ),
};
export const Preview: Story = {
  render: () => <AttachmentList files={[PHOTO]} />,
  play: async ({ canvasElement }) => {
    await userEvent.click(
      within(canvasElement).getByRole("button", { name: "Ver conversa-familia.png" }),
    );
    await expect(await within(document.body).findByRole("dialog")).toBeVisible();
  },
};
