/* Phones with a separator that also makes lists: only the shape of a Brazilian phone is one. */
import { spansOf, type Span } from "./span.js";

const between = String.raw`[\s,_|~()./•·-]{0,4}`;
/** Without the area code, "95000, 3000" is two amounts. */
const close = String.raw`(?:[\s_|~.-]{1,3}|,)`;
const area = String.raw`(?:\+?55${between})?\(?[1-9][1-9]${between}`;
const left = String.raw`(?<!\d|\d[.,])`;
const shapes = [
  String.raw`${area}9${between}\d{4}${between}\d{4}`,
  String.raw`${area}9\d{2}${between}\d{3}${between}\d{3}`,
  String.raw`9\d{4}${close}\d{4}`,
  // A comma is left out: "10,2500,3000" may be anything.
  String.raw`(?:\+?55[\s_|~()-]{0,4})?\(?[1-9][1-9][\s_|~()-]{0,4}[2-5]\d{3}[\s_|~-]{0,3}(?!(?:19|20)\d{2}(?!\d))\d{4}`,
  // A CPF: "000_111_222_33".
  String.raw`\d{3}[_|~]\d{3}[_|~]\d{3}[_|~]\d{2}`,
].map((shape) => new RegExp(String.raw`${left}${shape}(?!\d)`, "gu"));
/** "8,2,9,0,0,0,0,1,2,3,4": digit by digit. */
const spelled = /(?<!\d|\d[.,])\d(?:\s{0,2}[,_|~]\s{0,2}\d(?!\d)){9,12}/gu;
const whole = /^(?:55)?[1-9]{2}(?:9\d{8}|[2-5]\d{7})$/u;

export function phones(text: string): Span[] {
  return [
    ...shapes.flatMap((shape) => spansOf(text, shape)),
    ...spansOf(text, spelled).filter(({ start, end }) =>
      whole.test(text.slice(start, end).replaceAll(/\D/gu, "")),
    ),
  ];
}
