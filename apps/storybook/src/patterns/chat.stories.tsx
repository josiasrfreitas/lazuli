import type { Meta, StoryObj } from "@storybook/nextjs";
import { useState, type ReactElement } from "react";
import { expect, within } from "storybook/test";

import {
  bothProvidersUsage,
  personModels,
  personUsage,
  usageTime,
} from "../../../web/test/features/chat-person-fixture";
import {
  ModelSelect,
  type ChatModelOption,
} from "../../../web/src/features/chat-elements/model-select";
import { ChatUsagePopover } from "../../../web/src/features/chat-usage/usage-meters";

const meta = { title: "Patterns/Chat", parameters: { layout: "fullscreen" } } satisfies Meta;
export default meta;

type Story = StoryObj<typeof meta>;

function RelativeModels(): ReactElement {
  const [model, select] = useState<ChatModelOption["id"]>("gpt-6-luna");
  return <ModelSelect models={personModels} onChange={select} value={model} />;
}

export const Models: Story = {
  name: "Consumo relativo por modelo",
  render: () => <RelativeModels />,
  play: async ({ canvas, userEvent, canvasElement }) => {
    await userEvent.click(canvas.getByRole("combobox"));
    const list = await within(canvasElement.ownerDocument.body).findByRole("listbox");
    await expect(list).toHaveTextContent("1×");
    await expect(list).toHaveTextContent("20×");
    await expect(list).not.toHaveTextContent("US$");
  },
};

export const WeeklyUsage: Story = {
  name: "Uso semanal sem valores em dinheiro",
  render: () => <ChatUsagePopover now={usageTime} usage={personUsage} />,
  play: async ({ canvas, userEvent, canvasElement }) => {
    await userEvent.hover(canvas.getByRole("button"));
    const dialog = await within(canvasElement.ownerDocument.body).findByRole("dialog");
    await expect(dialog).toHaveTextContent("37%");
    await expect(dialog).not.toHaveTextContent("US$");
  },
};

export const WeeklyUsageByProvider: Story = {
  name: "Uso semanal da OpenAI e da Anthropic",
  render: () => <ChatUsagePopover now={usageTime} usage={bothProvidersUsage} />,
  play: async ({ canvas, userEvent, canvasElement }) => {
    await userEvent.hover(
      canvas.getByRole("button", {
        name: "Uso do chat: OpenAI 37% da semana, Anthropic 12% da semana",
      }),
    );
    const dialog = await within(canvasElement.ownerDocument.body).findByRole("dialog");
    await expect(dialog).toHaveTextContent("Anthropic · 12%");
    await expect(dialog).not.toHaveTextContent("US$");
  },
};
