import type { Meta, StoryObj } from "@storybook/nextjs";
import type { ReactElement } from "react";
import { expect, within } from "storybook/test";

import type { ChartForm, ChartRequest } from "../../../web/src/features/assistant/chart-form";
import { ChartPart } from "../../../web/src/features/assistant/chart-part";
import { recordedEngine } from "../../../web/test/support/recorded-assistant/engine";
import { AssistantSource } from "../../../web/src/features/assistant/use-result";

/* Every form a Lápis chart takes, over the invented results of the recorded answers. */

const source = { engine: recordedEngine(0), conversation: "story", restart: () => {} };

function Answer({ part, wide = false }: { part: ChartRequest; wide?: boolean }): ReactElement {
  return (
    <AssistantSource value={source}>
      <div
        className={wide ? "w-[min(72rem,calc(100vw-3rem))]" : "w-[min(44.5rem,calc(100vw-3rem))]"}
      >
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

type Style = NonNullable<ChartRequest["style"]>;

/** The look a chart takes when the answer asks for one; what is left out is the product's own. */
function styled(part: ChartRequest, chosen: Partial<Style>): ChartRequest {
  return {
    ...part,
    style: {
      sort: "as-given",
      top: null,
      labels: "none",
      legend: "auto",
      highlight: [],
      reference: null,
      palette: "categorical",
      subtitle: null,
      ...chosen,
    },
  };
}

const teachers: ChartRequest = {
  ...ages("bar-horizontal"),
  result: "teachers",
  ["x"]: "professor",
  title: "Alunos por professor",
  // As the server sends it: over every teacher, not only the ones drawn.
  referenceValue: 28.375,
};

const stages: ChartRequest = {
  ...ages("stacked-100"),
  result: "stage_by_age",
  ["x"]: "estagio",
  split: "faixa_etaria",
  title: "Faixa etária em cada estágio",
};

const statuses: ChartRequest = {
  ...ages("stacked"),
  result: "installments_by_status",
  ["x"]: "mes",
  ["y"]: "parcelas",
  split: "situacao",
  title: "Parcelas por situação",
};

const slots: ChartRequest = {
  ...ages("heatmap"),
  result: "students_by_slot",
  ["x"]: "hora",
  split: "dia",
  title: "Alunos por dia e horário",
};

export const SharesOfEachBar: Story = { args: { part: stages } };

export const SharesWritten: Story = { args: { part: styled(stages, { labels: "percent" }) } };

export const BarsAndLine: Story = { args: { part: money("combo", ["previsto_reais"]) } };

/** One measure in both marks: the line retraces the bars. */
export const BarsAndLineOfOneMeasure: Story = {
  args: { part: styled(money("combo", []), { labels: "value" }) },
};

export const HeatMap: Story = {
  args: { part: slots },
  play: async ({ canvas, userEvent }) => {
    const table = await canvas.findByRole("table");
    await expect(within(table).getByRole("rowheader", { name: "sábado" })).toBeInTheDocument();
    table.parentElement?.focus();
    await userEvent.keyboard("{ArrowRight}");
    await expect(await canvas.findByRole("status")).toHaveTextContent("segunda, 09:30: 18");
  },
};

export const RankingWithTheRestAddedUp: Story = {
  args: {
    part: styled(teachers, {
      sort: "value-desc",
      top: 5,
      labels: "both",
      reference: "mean",
      subtitle: "Os cinco com mais alunos e a soma dos demais",
    }),
  },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText("Outros")).toBeInTheDocument();
  },
};

export const Highlighted: Story = {
  args: {
    part: styled(
      { ...ages("bar") },
      { highlight: ["Adolescentes"], labels: "value", subtitle: "Quase metade dos alunos" },
    ),
  },
};

export const HighlightedRing: Story = {
  args: { part: styled(ages("ring"), { highlight: ["Adolescentes"], labels: "percent" }) },
};

export const MeanAcrossTheLine: Story = {
  args: {
    part: styled(
      { ...money("line", []), referenceValue: 54_311.73 },
      { reference: "mean", labels: "value" },
    ),
  },
};

export const StatusColors: Story = {
  args: { part: styled(statuses, { palette: "status", labels: "value" }) },
};

export const ShadesByValue: Story = {
  args: { part: styled(ages("bar"), { palette: "sequential", sort: "value-desc" }) },
};

export const HeatMapWithAHighlight: Story = {
  args: { part: styled(slots, { highlight: ["18:30"], labels: "value", legend: "hidden" }) },
};

/** The width an answer takes where there is room for it. */
export const Wide: Story = {
  args: { part: styled(money("combo", ["previsto_reais"]), { labels: "value" }), wide: true },
};
