import type { Meta, StoryObj } from "@storybook/nextjs";
import type { ReactElement } from "react";
import { expect, within } from "storybook/test";

import { UsageRing, UsageRingPair } from "@lazuli/ui";

const LOW = "Uso do chat: 10% da semana";
const NEAR = "Uso do chat: 86% da semana";
const FULL = "Uso do chat: 100% da semana";

const meta = {
  title: "Components/UsageRing",
  component: UsageRing,
  tags: ["autodocs"],
  args: { fraction: 0.1, label: LOW },
  parameters: {
    docs: {
      description: {
        component:
          "Anel de uso para espaços estreitos, como a barra do compositor: sem números em repouso. A partir de 80% usa o tom de alerta e no limite o de bloqueio; com neverBlocks para no tom de alerta.",
      },
    },
  },
} satisfies Meta<typeof UsageRing>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Normal: Story = {
  play: async ({ canvasElement }) => {
    const ring = within(canvasElement).getByRole("meter", {
      name: LOW,
    });
    await expect(ring).toHaveAttribute("aria-valuenow", "10");
  },
};

export const NearTheLimit: Story = {
  args: { fraction: 0.86, label: NEAR },
};

export const Reached: Story = {
  args: { fraction: 1, label: FULL },
};

export const NeverBlocks: Story = {
  args: { fraction: 1, label: FULL, neverBlocks: true },
};

const STATES = [
  { fraction: 0.1, label: LOW },
  { fraction: 0.86, label: NEAR },
  { fraction: 1, label: FULL },
];

const PAIR = "Uso do chat: OpenAI 37% da semana, Anthropic 64% da semana";
const PAIRS = [
  { outer: 0.37, inner: 0.64, label: PAIR },
  {
    outer: 0.86,
    inner: 0.12,
    label: "Uso do chat: OpenAI 86% da semana, Anthropic 12% da semana",
  },
  {
    outer: 0.37,
    inner: 1,
    label: "Uso do chat: OpenAI 37% da semana, Anthropic 100% da semana",
  },
];

function BothThemes(): ReactElement {
  return (
    <div className="grid gap-3">
      {(["light", "dark"] as const).map((theme) => (
        <div
          className={`${theme} flex items-center gap-4 rounded-md border border-border bg-card p-4 text-card-foreground`}
          key={theme}
        >
          <span className="text-caption">{theme === "light" ? "Tema claro" : "Tema escuro"}</span>
          {(["primary", "alternate"] as const).map((tone) =>
            STATES.map((state) => (
              <UsageRing
                fraction={state.fraction}
                key={`${tone}-${state.label}`}
                label={state.label}
                tone={tone}
              />
            )),
          )}
          {PAIRS.map((pair) => (
            <UsageRingPair key={pair.label} {...pair} />
          ))}
        </div>
      ))}
    </div>
  );
}

/** Two limits in one drawing: the first outside, the second inside, each with its own states. */
export const OneInsideTheOther: Story = {
  render: () => <UsageRingPair inner={0.64} label={PAIR} outer={0.37} />,
  play: async ({ canvasElement }) => {
    const rings = within(canvasElement).getByRole("img", { name: PAIR });
    await expect(rings.querySelectorAll(".lz-usage-ring-arc")).toHaveLength(2);
  },
};

export const InBothThemes: Story = {
  render: () => <BothThemes />,
};
