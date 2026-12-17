import { useState, type ReactElement } from "react";
import type { Meta, StoryObj } from "@storybook/nextjs";
import { expect, userEvent, within } from "storybook/test";

import { BalanceStrip, Button, type BalanceRow } from "@lazuli/ui";

const PAST: BalanceRow = {
  id: "past",
  title: "2026.2",
  opening: { id: "started", label: "Começaram", value: 253 },
  changes: [
    { id: "left", label: "Saíram", value: 9, operator: "subtract" },
    { id: "joined", label: "Entraram", value: 6, operator: "add" },
  ],
  closing: { id: "today", label: "Hoje, 17/12/2026", value: 250 },
};
/** 250 who are here today, 4 who finish and 12 who arrive. */
const KNOWN = 258;
const nextRow = (leaving: number): BalanceRow => ({
  id: "next",
  title: "2027.1",
  opening: { id: "today", label: "Hoje", value: 250 },
  changes: [
    { id: "leaving", label: "Saem", value: leaving, operator: "subtract" },
    { id: "finishing", label: "Concluem", value: 4, operator: "subtract" },
    { id: "fresh", label: "Novos", value: 12, operator: "add" },
  ],
  closing: { id: "forecast", label: "Previsão", value: KNOWN - leaving },
  note: "41 a definir",
});
const LEAVING = 7;
const ROWS = [PAST, nextRow(LEAVING)];

const meta = {
  title: "Components/BalanceStrip",
  component: BalanceStrip,
  tags: ["autodocs"],
  args: { rows: ROWS },
  decorators: [
    (Story) => (
      <div className="w-full max-w-4xl rounded-lg bg-card p-6">
        <Story />
      </div>
    ),
  ],
  parameters: {
    docs: {
      description: {
        component:
          "Sums written out: where it started, what came in and out, and where it ends. It only shows figures. The caller makes sure each sum closes, leaves out what is zero, and gives `undefined` while a value loads. A value that changes arrives with a short fade.",
      },
    },
  },
} satisfies Meta<typeof BalanceStrip>;
export default meta;
type Story = StoryObj<typeof meta>;

function Changing(): ReactElement {
  const [leaving, setLeaving] = useState(LEAVING);
  return (
    <div className="grid justify-items-start gap-4">
      <BalanceStrip rows={[PAST, nextRow(leaving)]} />
      <Button onClick={() => setLeaving(leaving + 1)} size="sm" variant="secondary">
        Registrar saída
      </Button>
    </div>
  );
}
const blank = (row: BalanceRow): BalanceRow => ({
  id: row.id,
  title: row.title,
  opening: { ...row.opening, value: undefined },
  changes: row.changes.map((term) => ({ ...term, value: undefined })),
  closing: { ...row.closing, value: undefined },
});

export const Playground: Story = {};
export const OneRow: Story = { args: { rows: [PAST] } };
export const Loading: Story = { args: { rows: ROWS.map((row) => blank(row)) } };
export const ValueChanges: Story = {
  render: () => <Changing />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Registrar saída" }));
    await expect(canvas.getByRole("region", { name: "2027.1" })).toHaveTextContent("=250");
  },
};
