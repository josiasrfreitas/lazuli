import type { Meta, StoryObj } from "@storybook/nextjs";
import type { ReactElement } from "react";
import { expect, userEvent, within } from "storybook/test";

import type { DrawnChart } from "../../../../packages/api/scripts/lapis-criativo/layers-drawn";
import { LayersChart } from "../../../web/src/features/lapis-criativo/layers-chart";
import fixtures from "./lapis-layers.fixtures.json";

/*
 * Prototype: charts Lápis would compose out of layers, as the server checked them. The file comes
 * from `packages/api/scripts/lapis-criativo/layers-fixtures.ts`, over invented results.
 */

type Drawn = { id: string; question: string; chart: DrawnChart };
const answers = fixtures as Drawn[];

function Answers({ ids }: { ids: readonly string[] }): ReactElement {
  const shown = ids.length === 0 ? answers : answers.filter(({ id }) => ids.includes(id));
  return (
    <div className="mx-auto grid w-[min(52rem,calc(100vw-3rem))] gap-8 py-6">
      {shown.map(({ id, question, chart }) => (
        <article className="grid min-w-0 gap-2" key={id}>
          <p className="m-0 text-control text-muted-foreground">{question}</p>
          <LayersChart chart={chart} />
        </article>
      ))}
    </div>
  );
}

const meta = {
  title: "Prototypes/Lápis chart layers",
  component: Answers,
  parameters: { layout: "fullscreen" },
} satisfies Meta<typeof Answers>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Every: Story = { args: { ids: [] } };

/** What the school asked for in words: bars and a line, the mean over them, the best month. */
export const Asked: Story = { args: { ids: ["barras-e-linha", "media-e-melhor-mes"] } };

export const Compared: Story = { args: { ids: ["semestres", "turma-e-escola"] } };

export const DifferentUnits: Story = { args: { ids: ["paineis", "indice"] } };

export const Sources: Story = {
  args: { ids: ["semestres"] },
  play: async ({ canvasElement }) => {
    await userEvent.click(
      within(canvasElement).getByRole("button", { name: "De onde vêm os dados" }),
    );
    const note = await within(document.body).findByText("Semestre anterior", { selector: "dt" });
    await expect(note).toBeVisible();
  },
};
