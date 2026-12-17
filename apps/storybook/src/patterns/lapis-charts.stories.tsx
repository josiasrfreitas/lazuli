import type { Meta, StoryObj } from "@storybook/nextjs";
import type { ReactElement } from "react";
import { expect, within } from "storybook/test";

import type { ChartForm, ChartRequest } from "../../../web/src/features/assistant/chart-form";
import { ChartPart } from "../../../web/src/features/assistant/chart-part";
import { recordedEngine } from "../../../web/test/support/recorded-assistant/engine";
import { AssistantSource } from "../../../web/src/features/assistant/use-result";

/* Every form a Lápis chart takes, over the invented results of the recorded answers. */

const source = { engine: recordedEngine(0), conversation: "story", restart: () => {} };

function Answer({ part }: { part: ChartRequest }): ReactElement {
  return (
    <AssistantSource value={source}>
      <div className="w-[min(44.5rem,calc(100vw-3rem))]">
        <ChartPart part={part} />
      </div>
    </AssistantSource>
  );
}

const meta = {
  title: "Patterns/Lápis charts",
  component: Answer,
  parameters: { layout: "fullscreen" },
} satisfies Meta<typeof Answer>;
export default meta;

type Story = StoryObj<typeof meta>;

function ages(form: ChartForm): ChartRequest {
  return {
    type: "chart",
    result: "age_bands",
    ["x"]: "faixa_etaria",
    ["y"]: "alunos",
    title: "Alunos ativos por faixa etária",
    form,
    extra: [],
    split: null,
  };
}

function money(form: ChartForm, extra: string[]): ChartRequest {
  return {
    type: "chart",
    result: "money_by_month",
    ["x"]: "mes",
    ["y"]: "recebido_reais",
    title: "Recebido por mês",
    form,
    extra,
    split: null,
  };
}

export const Bars: Story = { args: { part: ages("bar") } };

export const BarsLyingDown: Story = {
  args: {
    part: {
      ...ages("bar-horizontal"),
      result: "teachers",
      ["x"]: "professor",
      title: "Alunos por professor",
    },
  },
};

export const Stacked: Story = {
  args: {
    part: {
      ...ages("stacked"),
      result: "stage_by_age",
      ["x"]: "estagio",
      split: "faixa_etaria",
      title: "Alunos por estágio e faixa etária",
    },
  },
};

export const Line: Story = { args: { part: money("line", ["previsto_reais"]) } };

export const Area: Story = { args: { part: money("area", []) } };

/** One teacher has no record in May and nobody has one in July: the months stay, the lines break. */
function lessons(form: ChartForm): ChartRequest {
  return {
    ...ages(form),
    result: "lessons_by_teacher",
    ["x"]: "mes",
    ["y"]: "aulas",
    split: "professor",
    title: "Aulas dadas por mês",
  };
}

export const LineWithMissingMonths: Story = {
  args: { part: lessons("line") },
  play: async ({ canvas }) => {
    const plot = await canvas.findByRole("application");
    plot.focus();
    await expect(await canvas.findByRole("status")).toHaveTextContent(/Ana Exemplo: 14/u);
  },
};

export const AreaWithMissingMonths: Story = { args: { part: lessons("area") } };

export const Ring: Story = {
  args: { part: ages("ring") },
  play: async ({ canvas }) => {
    const legend = await canvas.findByText("Adolescentes");
    await expect(legend.closest("dl")).toHaveTextContent("46%");
    const plot = await canvas.findByRole("application");
    plot.focus();
    await expect(await canvas.findByText("Crianças: 54 · 22%")).toBeInTheDocument();
  },
};

export const Pie: Story = { args: { part: ages("pie") } };

/** A chart stored before the forms existed names two columns and opens as it always did. */
export const StoredBeforeTheForms: Story = {
  args: {
    part: {
      type: "chart",
      result: "revenue",
      ["x"]: "mes",
      ["y"]: "recebido_reais",
      title: "Recebido por mês em 2026",
    },
  },
};

export const ChangedByTheReader: Story = {
  args: { part: ages("ring") },
  play: async ({ canvas, userEvent, canvasElement }) => {
    await userEvent.click(await canvas.findByRole("combobox"));
    const list = await within(canvasElement.ownerDocument.body).findByRole("listbox");
    await expect(list).not.toHaveTextContent("Linha");
    await userEvent.click(within(list).getByRole("option", { name: "Pizza" }));
    await expect(await canvas.findByText("Total")).toBeInTheDocument();
    await expect(canvas.getByRole("combobox")).toHaveTextContent("Pizza");
  },
};
