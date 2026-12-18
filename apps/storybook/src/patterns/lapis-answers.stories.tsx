import type { Meta, StoryObj } from "@storybook/nextjs";
import type { ReactElement, ReactNode } from "react";
import { expect } from "storybook/test";

import { AssistantHome } from "../../../web/src/features/assistant/assistant-home";
import { storyEngine } from "./lapis-answers.fixtures";

/*
 * Whole conversations with Lápis, in the place the Início gives them: the rail at the left, the bar
 * at the top and the page's own header take the same room as in the product.
 */

function Frame({
  newConversation,
  body,
}: {
  newConversation: ReactNode;
  body: ReactNode;
}): ReactElement {
  return (
    <div className="fixed inset-0 grid grid-cols-[minmax(0,1fr)] grid-rows-[3.5rem_3rem_minmax(0,1fr)] bg-background sm:grid-cols-[2.9375rem_minmax(0,1fr)]">
      <div className="row-span-3 hidden bg-navigation sm:block" />
      <div className="border-b border-border" />
      <div className="flex items-center justify-between px-6">
        <span className="font-display text-page-title text-heading">Início</span>
        {newConversation}
      </div>
      <div className="flex min-h-0 flex-col">{body}</div>
    </div>
  );
}

function Conversation(): ReactElement {
  return (
    <AssistantHome
      engine={storyEngine}
      frame={(parts) => <Frame {...parts} />}
      name="Clara"
      subjects={[]}
    />
  );
}

const meta = {
  title: "Patterns/Lápis answers",
  component: Conversation,
  parameters: { layout: "fullscreen" },
} satisfies Meta<typeof Conversation>;
export default meta;

type Story = StoryObj<typeof meta>;

const BY_MONTH = "Recebido por mês";
function asking(question: string, expected: string): Story {
  return {
    play: async ({ canvas, userEvent }) => {
      await userEvent.type(await canvas.findByRole("textbox"), `${question}{Enter}`);
      const [first] = await canvas.findAllByText(expected);
      await expect(first).toBeInTheDocument();
    },
  };
}

/** Six columns, long names and 47 rows. */
export const SixColumns: Story = asking("Quais turmas estão abertas?", "Turma Exemplo 01");

/** Eight columns, two of them people, dates, states and money. */
export const EightColumns: Story = asking("Quais parcelas estão atrasadas?", "Vencimento");

/** Three short columns stay as narrow as they are. */
export const ThreeShortColumns: Story = asking("E as reposições?", "Conversation Upper");

export const BarsAndTotal: Story = asking("Mostre em barras", "Recebido no mês");

/** Formatted text, numbers and a table in one answer. */
export const TextNumbersAndTable: Story = asking("Como está dezembro?", "Alunos ativos");

export const Grouped: Story = asking("Agrupe por estágio", "Turma Exemplo 01");

export const FirstRows: Story = asking("Só as primeiras", "Vencimento");

export const SideBySide: Story = asking("Lado a lado", "Próxima");

export const MoneyByMonth: Story = asking("Quanto recebemos por mês?", BY_MONTH);

/** The same single measure as bars and a line over them. */
export const BarsAndLine: Story = asking("Mostre em barras e linha", BY_MONTH);

export const HeatMap: Story = asking("Quais horários são mais cheios?", "Alunos por dia e horário");

export const TextOnly: Story = asking("Me dê um resumo", "Como está dezembro");

/** Few points, many points, and the three kinds of part in one answer. */
export const ThreeMonths: Story = asking("Como foi o trimestre?", BY_MONTH);
export const TwentyFourMonths: Story = asking("E os últimos dois anos?", BY_MONTH);
export const TextChartAndTable: Story = asking("Mostre tudo junto", "Reposições a marcar");
