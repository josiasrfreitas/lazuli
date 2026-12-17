/*
 * What decides whether a chart form tells the truth about its values. The server checks a chart
 * before sending it and the screen before offering another form, both by these rules.
 */

type Measure = { name: string; unit?: string | undefined };

const HUNDRED = 100;
/** What the parts of each unit add up to. */
const WHOLES: ReadonlyMap<string, number> = new Map([
  ["%", HUNDRED],
  ["percent", HUNDRED],
  ["ratio", 1],
]);
/** A calculation may name a percentage without saying its unit or its scale. */
const PERCENTAGE = /(?:^|_)(?:pct|percent|percentual|percentuais|porcentagem|frequencia)(?:_|$)/iu;
/** Each part may have been rounded to the nearest point. */
const HALF_POINT = 0.005;
const PRECISION = 1e-9;

function wholesOf({ name, unit }: Measure): readonly number[] {
  if (unit === undefined) return PERCENTAGE.test(name) ? [...new Set(WHOLES.values())] : [];
  const whole = WHOLES.get(unit);
  return whole === undefined ? [] : [whole];
}

/**
 * Whether the values may be drawn as the parts of one total. Amounts always may; percentages only
 * when they add up to the whole, since 90% of one class and 85% of another are parts of nothing.
 */
export function sharesOneWhole(measure: Measure, values: readonly number[]): boolean {
  const wholes = wholesOf(measure);
  const sum = values.reduce((total, value) => total + value, 0);
  return (
    wholes.length === 0 ||
    wholes.some((whole) => Math.abs(sum - whole) <= whole * HALF_POINT * values.length + PRECISION)
  );
}

const LONG_NAME = 14;
const MANY_NAMES = 12;
const MANY_LONG_NAMES = 6;

/** Too many names, or names too long, to stand side by side under bars. */
export function namesCrowd(names: readonly string[]): boolean {
  if (names.length > MANY_NAMES) return true;
  return names.length > MANY_LONG_NAMES && names.some((name) => name.length > LONG_NAME);
}
