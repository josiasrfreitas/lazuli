import type { ReactElement } from "react";
import type { Meta, StoryObj } from "@storybook/nextjs";
import { ChevronDown } from "lucide-react";
import { expect, userEvent, within } from "storybook/test";

import {
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  type CollapsibleContentProps,
} from "@lazuli/ui";

type Args = { motion: NonNullable<CollapsibleContentProps["motion"]> };

const SECTIONS = [
  { id: "confirm", title: "Confirmar agora", people: ["Ana Beatriz", "Caio Fernandes"] },
  { id: "new", title: "Novos", people: ["Duda Martins", "Enzo Prado", "Helena Vasconcelos"] },
  { id: "leaving", title: "Saem", people: ["Milena"] },
];

function Sections({ motion }: Args): ReactElement {
  return (
    <div className="w-96 rounded-lg bg-card p-4">
      {SECTIONS.map(({ id, title, people }) => (
        <Collapsible className="border-b border-border last:border-0" key={id}>
          <CollapsibleTrigger className="group flex w-full items-center justify-between rounded-sm py-3 text-control font-semibold outline-none focus-visible:shadow-focus">
            {title}
            <ChevronDown
              aria-hidden="true"
              className="size-4 text-interactive transition-transform duration-base ease-standard group-data-panel-open:rotate-180 motion-reduce:transition-none"
            />
          </CollapsibleTrigger>
          <CollapsibleContent motion={motion}>
            <ul className="grid gap-2 pb-4">
              {people.map((name) => (
                <li className="flex items-center justify-between text-control" key={name}>
                  {name}
                  <Button size="sm" variant="secondary">
                    Abrir
                  </Button>
                </li>
              ))}
            </ul>
          </CollapsibleContent>
        </Collapsible>
      ))}
    </div>
  );
}

const meta = {
  title: "Components/Collapsible",
  tags: ["autodocs"],
  args: { motion: "height" },
  argTypes: { motion: { control: "inline-radio", options: ["none", "fade", "height"] } },
  render: (args) => <Sections {...args} />,
  parameters: {
    docs: {
      description: {
        component:
          "A section that opens from its trigger. `fade` moves only the panel. `height` also slides what is below it, for a list of sections. Both are instant under reduced motion.",
      },
    },
  },
} satisfies Meta<Args>;
export default meta;
type Story = StoryObj<Args>;

export const Playground: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const trigger = canvas.getByRole("button", { name: "Novos" });
    await userEvent.click(trigger);
    await expect(trigger).toHaveAttribute("aria-expanded", "true");
    await expect(await canvas.findByText("Duda Martins")).toBeVisible();
  },
};
export const Fade: Story = { args: { motion: "fade" } };
