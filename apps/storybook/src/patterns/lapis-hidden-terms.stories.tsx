import type { Meta, StoryObj } from "@storybook/nextjs";
import { useState, type ReactElement } from "react";
import { expect, userEvent, waitFor, within } from "storybook/test";

import { AssistantTranscript } from "../../../web/src/features/assistant/transcript";
import { applyEvent, startTurn, type Turn } from "../../../web/src/features/assistant/turn";

/* What Lápis did not read of a question, with an invented answer: no model and no server. */

const question = "quantos alunos vêm na quermesse? o Jorge Exemplo pediu no 82 90000-1234";
const found: Turn["hidden"] = [
  { text: "quermesse", releasable: true },
  { text: "Jorge Exemplo", releasable: true },
  { text: "82 90000-1234", releasable: false },
];

function answered(release: readonly string[]): Turn {
  const delta = release.includes("quermesse")
    ? "Ainda não há presença registrada para a **quermesse**. Também não encontrei **Jorge Exemplo** no cadastro."
    : "Não encontrei **quermesse** nem **Jorge Exemplo** no cadastro. Pode me dizer a turma?";
  const events: Parameters<typeof applyEvent>[1][] = [
    { type: "hidden", terms: found.filter(({ text }) => !release.includes(text)) },
    { type: "text", position: 0, delta },
    { type: "done" },
  ];
  let turn: Turn = { ...startTurn(`turn-${release.join("-")}`, question), release };
  for (const event of events) turn = applyEvent(turn, event);
  return turn;
}

function Conversation(): ReactElement {
  const [release, setRelease] = useState<readonly string[]>([]);
  return (
    <div className="flex h-dvh min-h-0 w-screen flex-col bg-background p-6">
      <div className="mx-auto min-h-0 w-full max-w-3xl flex-1">
        <AssistantTranscript
          landing={false}
          onRelease={(text) => setRelease((before) => [...before, text])}
          onRetry={() => {}}
          turns={[answered(release)]}
        />
      </div>
    </div>
  );
}

const meta = {
  title: "Patterns/Lápis hidden terms",
  component: Conversation,
  parameters: { layout: "fullscreen" },
} satisfies Meta<typeof Conversation>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Hidden: Story = {
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText(/Por privacidade/u)).toBeVisible();
  },
};

export const Released: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: /Liberar “quermesse”/u }));
    await waitFor(() => expect(canvas.queryByRole("button", { name: /quermesse/u })).toBeNull());
  },
};
