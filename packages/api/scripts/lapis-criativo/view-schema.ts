import { z } from "zod/v4";

import { layeredChart } from "./layers-schema.js";

/*
 * A visual Lápis composes out of small pieces. A piece never carries a value: `r4.saldo_reais` is a
 * column of a result of one row, and inside `repeat` `.saldo_reais` is a column of the row at hand.
 * Sizes, colours, spacing and formats are the system's.
 */
const field = z.string();

const text = z.strictObject({
  piece: z.literal("text"),
  /** Words, with values as `{{r4.saldo_reais}}`. */
  text: field,
  role: z.enum(["title", "body", "note"]),
});
const number = z.strictObject({
  piece: z.literal("number"),
  value: field,
  label: field,
  /** What it is compared with, in the same unit. */
  compare: field.nullable(),
});
const tag = z.strictObject({
  piece: z.literal("tag"),
  text: field,
  tone: z.enum(["neutral", "good", "attention", "bad"]),
});
const bar = z.strictObject({
  piece: z.literal("bar"),
  value: field,
  label: field,
  /** The whole; left null, the largest of the repeated ones, or 100 for a percent. */
  of: field.nullable(),
});
const spark = z.strictObject({
  piece: z.literal("spark"),
  result: field,
  ["y"]: field,
  label: field,
});
const timeline = z.strictObject({
  piece: z.literal("timeline"),
  result: field,
  date: field,
  title: field,
  note: field.nullable(),
});
const table = z.strictObject({ piece: z.literal("table"), result: field, columns: z.array(field) });
const chart = z.strictObject({ piece: z.literal("chart"), chart: layeredChart });

export type Leaf =
  | z.infer<typeof text>
  | z.infer<typeof number>
  | z.infer<typeof tag>
  | z.infer<typeof bar>
  | z.infer<typeof spark>
  | z.infer<typeof timeline>
  | z.infer<typeof table>
  | z.infer<typeof chart>;
export type Piece =
  | Leaf
  | { piece: "stack" | "row"; children: Piece[] }
  | { piece: "card"; title: string | null; children: Piece[] }
  | { piece: "repeat"; result: string; limit: number; child: Piece }
  | {
      piece: "when";
      value: string;
      test: "eq" | "ne" | "gt" | "lt";
      than: string | number | boolean;
      child: Piece;
    };

export const piece: z.ZodType<Piece> = z.lazy(() =>
  z.union([
    text,
    number,
    tag,
    bar,
    spark,
    timeline,
    table,
    chart,
    z.strictObject({ piece: z.enum(["stack", "row"]), children: z.array(piece) }),
    z.strictObject({
      piece: z.literal("card"),
      title: field.nullable(),
      children: z.array(piece),
    }),
    z.strictObject({ piece: z.literal("repeat"), result: field, limit: z.number(), child: piece }),
    z.strictObject({
      piece: z.literal("when"),
      value: field,
      test: z.enum(["eq", "ne", "gt", "lt"]),
      than: z.union([z.string(), z.number(), z.boolean()]),
      child: piece,
    }),
  ]),
);
export const view = z.strictObject({ type: z.literal("view"), title: field, root: piece });
export type View = z.infer<typeof view>;

export const viewGuide = `view compõe peças pequenas: stack (uma sob a outra), row (lado a lado), card, text, number, tag, bar, spark (minigráfico), timeline, table, chart (um layers), repeat (uma peça por linha do resultado, até 50) e when (mostra só se).
Valor é sempre ligação, nunca digitado: "r4.saldo_reais" para resultado de uma linha, ".saldo_reais" para a linha atual do repeat. Em textos use {{r4.saldo_reais}}. Não escreva números, nomes ou datas de dados à mão: calcule antes e ligue.
Sistema cuida de cor, tamanho, formato e escala. tag.tone só com sentido real: good, attention, bad. Para uma resposta simples, use text, table ou chart, sem view.`;
