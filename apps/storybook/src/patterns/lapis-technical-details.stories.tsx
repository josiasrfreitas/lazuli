import type { Meta, StoryObj } from "@storybook/nextjs";
import type { ComponentProps, ReactElement } from "react";
import { expect, userEvent, within } from "storybook/test";

import { TechnicalDetails } from "../../../web/src/features/assistant/technical-details";

/* The developer's details under an answer, over an invented answer: pseudonyms, no person. */

const details: ComponentProps<typeof TechnicalDetails>["details"] = {
  steps: 3,
  fallback: false,
  delivered: 1,
  pieces: [
    { attempt: 1, type: "text", outcome: "accepted" },
    { attempt: 1, type: "chart", outcome: "refused", code: "chart_too_many_series" },
  ],
  tools: [
    {
      tool: "read",
      input: JSON.stringify({ nome: "lista_pagamentos", filtros: { de: "2026-07-01" } }, null, 2),
      outcome: "ok",
      rows: 1184,
      duration_ms: 42,
    },
    {
      tool: "read",
      input: JSON.stringify({ nome: "lista_alunos", filtros: { nomeContem: "ALUNO_3" } }, null, 2),
      outcome: "refused",
      code: "read_person_not_found",
      message: "Não encontrei ALUNO_3 nesta lista.",
      duration_ms: 18,
    },
    {
      tool: "calculate",
      input: JSON.stringify(
        {
          ids: ["r1"],
          sql: "SELECT turma, SUM(pago_reais) AS receita_reais\nFROM r1\nGROUP BY turma\nORDER BY receita_reais DESC",
        },
        null,
        2,
      ),
      outcome: "ok",
      rows: 14,
      duration_ms: 9,
    },
  ],
};

function Answer(): ReactElement {
  return (
    <div className="w-[min(44.5rem,calc(100vw-3rem))] p-6">
      <p className="mb-2">A receita do semestre foi de R$ 182.168,73, somando os recebimentos.</p>
      <TechnicalDetails details={details} />
    </div>
  );
}

const meta = {
  title: "Patterns/Lápis technical details",
  component: Answer,
  parameters: { layout: "fullscreen" },
} satisfies Meta<typeof Answer>;
export default meta;

type Story = StoryObj<typeof meta>;

export const Closed: Story = {};

export const Open: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: /Detalhes técnicos/u }));
    await userEvent.click(canvas.getByRole("button", { name: /Cálculo/u }));
    await expect(canvas.getByText(/GROUP BY turma/u)).toBeVisible();
  },
};
