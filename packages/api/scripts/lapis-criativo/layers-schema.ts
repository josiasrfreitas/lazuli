import { z } from "zod/v4";

/*
 * A chart made of layers over one x. Each layer points at its own result, and nothing here carries a
 * value: a number comes from a column, or from words the person wrote (`goal`). Colour, dashes,
 * scales, legends and the note on a missing month are the system's.
 */
const field = z.string();
const place = { result: field, ["x"]: field };
/** Whole months added to the layer's own, so that another period falls under this one. */
const shift = z.number().nullable();

const series = z.strictObject({
  mark: z.enum(["bar", "line", "area", "point"]),
  ...place,
  ["y"]: field,
  name: field,
  /** One series for each value of this column. */
  split: field.nullable(),
  stack: z.boolean(),
  shift,
  /** `@max`, `@min`, `@last`, `@goal` (reached it), or a column that is true where the mark stands out. */
  focus: field.nullable(),
  /** The column written beside each mark. */
  label: field.nullable(),
});
const band = z.strictObject({
  mark: z.literal("band"),
  ...place,
  low: field,
  high: field,
  name: field,
  shift,
});
/** A level across the panel, from a result of one row. */
const rule = z.strictObject({
  mark: z.literal("rule"),
  result: field,
  ["y"]: field,
  name: field,
});
/** A level the person stated. `said` is their own words, which the server finds and reads. */
const goal = z.strictObject({ mark: z.literal("goal"), said: field, name: field });

export const layer = z.union([series, band, rule, goal]);
export const layeredChart = z.strictObject({
  type: z.literal("layers"),
  title: field,
  width: z.enum(["full", "half"]),
  axis: z.enum(["month", "day", "category", "number"]),
  /** One panel for each unit, on the same x. */
  panels: z.array(z.strictObject({ title: field.nullable(), layers: z.array(layer) })),
});
export type Layer = z.infer<typeof layer>;
export type LayeredChart = z.infer<typeof layeredChart>;

/** What the prompt gains. Examples of whole charts belong to N2, not here. */
export const layersGuide = `layers desenha camadas sobre o mesmo x, cada uma com seu resultado. axis=month, day, category ou number (só point e line). mark: bar, line, area, point; band usa low e high; rule é um nível vindo de resultado de uma linha (média, mediana, outro grupo); goal só quando a pessoa disser a meta: copie em said as palavras dela, nunca invente meta.
Calcule tudo antes: média móvel, acumulado, índice e tendência com motor sql e OVER. Termine em _reais, _pct ou _indice as colunas calculadas. Médias de meses excluem o mês em curso.
Para outro período use shift: meses somados ao x da camada (6 põe janeiro sob julho, 12 compara com o ano anterior). focus destaca "@max", "@min", "@last", "@goal" (bateu a meta) ou coluna booleana. split separa séries e stack empilha.
Cada painel tem uma só unidade. Unidades diferentes: até 3 painéis no mesmo x ou, para comparar ritmo, índice base 100. Até 5 camadas por painel. Mês sem registro fica vazio, não é zero.`;
