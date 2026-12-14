import type { ReactElement } from "react";
import { Answer } from "./answer";
import type { Form } from "./contract";
import { examples } from "./examples";
const names: Record<Form, string> = {
  number: "Número",
  bars: "Barras",
  grouped: "Barras agrupadas",
  stacked: "Barras empilhadas",
  line: "Linha",
  multiples: "Pequenos múltiplos",
  table: "Tabela",
  pivot: "Tabela dinâmica",
  scatter: "Dispersão",
  histogram: "Histograma",
  funnel: "Funil",
  cohort: "Mapa de coortes",
};
export function AnswerLab(): ReactElement {
  return (
    <div className="mx-auto grid w-full max-w-4xl min-w-0 grid-cols-1 gap-5 p-4">
      <header>
        <h1 className="font-display text-page-title">Formas de resposta</h1>
        <p className="text-muted-foreground">Laboratório · Dados fictícios</p>
      </header>
      {(Object.keys(examples) as Form[]).map((form) => (
        <article
          key={form}
          id={form}
          className="grid min-w-0 grid-cols-1 gap-4 rounded-xl bg-card p-4 sm:p-6"
        >
          <header>
            <p className="text-caption text-muted-foreground">{names[form]} · Dados fictícios</p>
            <h2 className="text-panel-title font-semibold">{examples[form].title}</h2>
          </header>
          <Answer form={form} result={examples[form].result} />
        </article>
      ))}
    </div>
  );
}
