import { useState, type ReactElement } from "react";
import type { Meta, StoryObj } from "@storybook/nextjs";
import Link from "next/link";
import { expect, userEvent, within } from "storybook/test";

import { PagePath, RecordPager } from "@lazuli/ui";

const HOME = "Rematrícula 2027.1";
const NEXT = "Próximo aluno";

const meta = {
  title: "Components/PagePath",
  component: PagePath,
  tags: ["autodocs"],
  args: {
    title: "Connect 2",
    items: [{ id: "home", label: HOME, render: <Link href="#home" /> }],
  },
  parameters: {
    docs: {
      description: {
        component:
          "The levels above a page on the same line as its title, and the previous and next record in the list it came from. Links belong to the app's router: pass one in `render`. The title can receive focus, so a page can say where it is on arrival. Do not show it together with the breadcrumb of the top bar.",
      },
    },
  },
} satisfies Meta<typeof PagePath>;
export default meta;
type Story = StoryObj<typeof meta>;

const LEVELS = [
  { id: "home", label: HOME, render: <Link href="#home" /> },
  { id: "room", label: "Connect 2", render: <Link href="#room" /> },
];

function Paged(): ReactElement {
  const [index, setIndex] = useState(0);
  return (
    <div className="flex w-full max-w-3xl flex-wrap items-center justify-between gap-3">
      <PagePath items={LEVELS} />
      <RecordPager
        index={index}
        nextLabel={NEXT}
        onMove={setIndex}
        previousLabel="Aluno anterior"
        total={3}
      />
    </div>
  );
}

export const Playground: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("link", { name: HOME })).toBeVisible();
    await expect(canvas.getByRole("heading", { level: 1 })).toHaveTextContent("Connect 2");
  },
};
export const TitleOnly: Story = { args: { items: [], title: HOME } };
/** A page with its own title below, as a person has. */
export const WithPager: Story = {
  render: () => <Paged />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("button", { name: "Aluno anterior" })).toBeDisabled();
    await userEvent.click(canvas.getByRole("button", { name: NEXT }));
    await userEvent.click(canvas.getByRole("button", { name: NEXT }));
    await expect(canvas.getByText(/3 de 3/u)).toBeVisible();
    await expect(canvas.getByRole("button", { name: NEXT })).toBeDisabled();
  },
};
export const LongTitle: Story = {
  render: (args) => (
    <div className="w-80">
      <PagePath {...args} title="Conversação avançada para adultos, sábado de manhã" />
    </div>
  ),
};
