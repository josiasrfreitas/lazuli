import type { Meta, StoryObj } from "@storybook/nextjs";
import type { ReactElement } from "react";
import { expect, within } from "storybook/test";

import { UsageMeter } from "@lazuli/ui";

const STATE_LABELS = { near: "Perto do limite", reached: "Limite atingido" };

const meta = {
  title: "Components/UsageMeter",
  component: UsageMeter,
  tags: ["autodocs"],
  args: {
    label: "Semana",
    fraction: 0.4,
    resetLabel: "renova em 2 h 10 min",
    stateLabels: STATE_LABELS,
  },
  parameters: {
    docs: {
      description: {
        component:
          "Medidor de limite: proporção usada e quando renova. A partir de 80% usa o tom de alerta e no limite o tom de bloqueio; nunca o dourado de atenção.",
      },
    },
  },
} satisfies Meta<typeof UsageMeter>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Normal: Story = {};

export const NearTheLimit: Story = {
  args: { fraction: 0.86 },
};

export const Reached: Story = {
  args: { label: "Semana", fraction: 1, resetLabel: "renova na segunda-feira" },
  play: async ({ canvasElement }) => {
    const meter = within(canvasElement).getByRole("meter", { name: "Semana" });
    await expect(meter).toHaveAttribute("aria-valuenow", "100");
  },
};

function WeeklyMeter(): ReactElement {
  return (
    <div className="grid w-96 gap-4">
      <UsageMeter
        detail="US$ 0,30 de US$ 1,00"
        fraction={0.3}
        label="Semana"
        resetLabel="renova na segunda-feira"
        stateLabels={STATE_LABELS}
      />
    </div>
  );
}

export const WithDeveloperAmounts: Story = {
  render: () => <WeeklyMeter />,
};
