import { pagamento } from "./pagamento.js";
import { aluno } from "./aluno.js";
import { interessado } from "./interessado.js";
import { parcela } from "./parcela.js";
import { chamada } from "./presenca.js";
import { matricula } from "./matricula.js";
import { pendencia } from "./pendencia.js";
import { rematricula } from "./rematricula.js";
import { material } from "./material.js";
export const facts = [
  parcela,
  pagamento,
  chamada,
  matricula,
  aluno,
  interessado,
  rematricula,
  material,
  pendencia,
] as const;
export type Fact = (typeof facts)[number];
export type FactMeasure = Fact["measures"][number];

export const measures: FactMeasure[] = [
  ...parcela.measures,
  ...pagamento.measures,
  ...chamada.measures,
  ...matricula.measures,
  ...rematricula.measures,
  ...material.measures,
  ...aluno.measures,
  ...interessado.measures,
  ...pendencia.measures,
];
