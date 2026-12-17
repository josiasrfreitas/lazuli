import { useState, type ReactElement } from "react";
import type { Meta, StoryObj } from "@storybook/nextjs";
import { Bold, Pencil, Trash2 } from "lucide-react";
import { expect, userEvent, within } from "storybook/test";

import { IconAction } from "@lazuli/ui";

const meta = {
  title: "Components/IconAction",
  component: IconAction,
  tags: ["autodocs"],
  args: { icon: <Pencil aria-hidden="true" />, label: "Editar anotação", hint: "Editar" },
  argTypes: { icon: { control: false } },
  parameters: {
    docs: {
      description: {
        component:
          "A button with only an icon, for actions repeated in a list. `label` is the whole action and its object; `hint` is what shows on hover and focus when fewer words are enough. `aria-pressed` gives it the look of a toggle.",
      },
    },
  },
} satisfies Meta<typeof IconAction>;
export default meta;
type Story = StoryObj<typeof meta>;

function Toggle(): ReactElement {
  const [on, setOn] = useState(true);
  return (
    <IconAction
      aria-pressed={on}
      hint="Negrito (Ctrl+B)"
      icon={<Bold aria-hidden="true" />}
      label="Negrito"
      onClick={() => setOn(!on)}
    />
  );
}

export const Playground: Story = {
  play: async ({ canvasElement }) => {
    const button = within(canvasElement).getByRole("button", { name: "Editar anotação" });
    await userEvent.hover(button);
    await expect(await within(document.body).findByText("Editar")).toBeVisible();
  },
};
export const Variants: Story = {
  render: () => (
    <div className="flex gap-2">
      <IconAction icon={<Pencil aria-hidden="true" />} label="Editar" />
      <IconAction icon={<Pencil aria-hidden="true" />} label="Editar" variant="secondary" />
      <IconAction icon={<Trash2 aria-hidden="true" />} label="Apagar" variant="destructive-ghost" />
      <IconAction disabled icon={<Pencil aria-hidden="true" />} label="Editar" />
    </div>
  ),
};
export const Pressed: Story = { render: () => <Toggle /> };
