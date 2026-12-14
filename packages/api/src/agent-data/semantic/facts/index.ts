import { parcela } from "./parcela.js";
import { chamada } from "./presenca.js";
import { matricula } from "./matricula.js";
import { rematricula } from "./rematricula.js";
import { material } from "./material.js";
export const facts = [parcela, chamada, matricula, rematricula, material] as const;
export type Fact = (typeof facts)[number];
export type FactMeasure = Fact["measures"][number];

export const measures: FactMeasure[] = [
  ...parcela.measures,
  ...chamada.measures,
  ...matricula.measures,
  ...rematricula.measures,
  ...material.measures,
];
