import type { Meta, StoryObj } from "@storybook/nextjs";
import type { ReactElement } from "react";
import { expect } from "storybook/test";

import {
  AvatarFigure,
  AvatarVacant,
  type AvatarFigureProps,
  type AvatarMark,
  type AvatarSize,
} from "@lazuli/ui";

import { PORTRAITS } from "../support/portraits";

const meta = {
  title: "Components/AvatarFigure",
  component: AvatarFigure,
  tags: ["autodocs"],
  args: { name: "Ana Beatriz Nogueira", photo: PORTRAITS[0], mark: "warning", size: "xl" },
  argTypes: {
    mark: {
      control: "inline-radio",
      options: [undefined, "check", "warning", "graduation", "question"],
    },
    size: { control: "inline-radio", options: ["sm", "md", "lg", "xl", "2xl"] },
  },
  parameters: {
    docs: {
      description: {
        component:
          "A person with a photo and one small state mark on the corner. The state never replaces the photo, and the initials stay when there is none or it does not load. It is decorative: the trigger or the text beside it says the name and the state in words. `children` replaces the picture for an avatar that finds its own photo.",
      },
    },
  },
} satisfies Meta<typeof AvatarFigure>;
export default meta;
type Story = StoryObj<typeof meta>;

const SIZES: AvatarSize[] = ["sm", "md", "lg", "xl", "2xl"];
const MARKS: { mark?: AvatarMark; label: string }[] = [
  { label: "Sem marca" },
  { mark: "check", label: "Confirmado" },
  { mark: "warning", label: "Em risco" },
  { mark: "graduation", label: "Conclui" },
  { mark: "question", label: "Sem nota" },
];

function Labelled({ label, ...figure }: AvatarFigureProps & { label: string }): ReactElement {
  return (
    <div className="grid justify-items-center gap-2">
      <AvatarFigure {...figure} />
      <span className="text-caption text-muted-foreground">{label}</span>
    </div>
  );
}

export const Playground: Story = {
  play: async ({ canvasElement }) => {
    const figure = canvasElement.querySelector('[data-slot="avatar-figure"]');
    await expect(figure).toHaveAttribute("aria-hidden", "true");
    await expect(figure?.querySelector("[data-mark]")).toHaveAttribute("data-mark", "warning");
  },
};
/** The photo and the initials take the same marks. */
export const Marks: Story = {
  render: () => (
    <div className="grid gap-6 rounded-lg bg-card p-6">
      {[PORTRAITS[0], undefined].map((photo) => (
        <div className="flex flex-wrap gap-8" key={photo ?? "initials"}>
          {MARKS.map(({ mark, label }) => (
            <Labelled
              key={label}
              label={label}
              mark={mark}
              name="Ana Beatriz Nogueira"
              photo={photo}
              size="lg"
            />
          ))}
        </div>
      ))}
    </div>
  ),
};
export const Sizes: Story = {
  render: () => (
    <div className="flex items-end gap-6 rounded-lg bg-card p-6">
      {SIZES.map((size) => (
        <AvatarFigure
          key={size}
          mark="check"
          name="Caio Fernandes"
          photo={PORTRAITS[1]}
          size={size}
        />
      ))}
    </div>
  ),
};
/** Outlined and named when new; quieter when on the way out. */
export const NewAndLeaving: Story = {
  render: () => (
    <div className="flex items-center gap-8 rounded-lg bg-card p-6">
      <AvatarFigure name="Duda Martins" outlined photo={PORTRAITS[2]} />
      <AvatarFigure label="Novo" name="Duda Martins" outlined photo={PORTRAITS[2]} size="xl" />
      <AvatarFigure
        label="Novo"
        mark="check"
        name="Duda Martins"
        outlined
        photo={PORTRAITS[2]}
        size="2xl"
      />
      <AvatarFigure faded name="Enzo Prado" photo={PORTRAITS[3]} size="xl" />
    </div>
  ),
};
export const PhotoThatDoesNotLoad: Story = { args: { photo: "/missing-photo.jpg" } };
/** Empty places. The last one is where something dragged would land. */
export const Vacant: Story = {
  render: () => (
    <div className="flex items-center gap-4 rounded-lg bg-card p-6">
      <AvatarFigure name="Caio Fernandes" photo={PORTRAITS[1]} />
      <AvatarVacant />
      <AvatarVacant count={7} />
      <AvatarVacant size="xl" />
      <AvatarVacant target />
    </div>
  ),
};
