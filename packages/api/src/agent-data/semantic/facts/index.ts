import { parcela } from "./parcela.js";
import { chamada } from "./presenca.js";
import { matricula } from "./matricula.js";
export const facts = [parcela, chamada, matricula] as const;
export type Fact = (typeof facts)[number];
export type FactMeasure = Fact["measures"][number];

export const measures: FactMeasure[] = [
  ...parcela.measures,
  ...chamada.measures,
  ...matricula.measures,
];
