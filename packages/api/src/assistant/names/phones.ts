/* Phones with a separator that also makes lists: only the shape of a Brazilian phone is one. */
import { spansOf, type Span } from "./span.js";

/** The area codes there are. */
const area = String.raw`(?:1[1-9]|2[12478]|3[1-578]|4[1-9]|5[1345]|6[1-9]|7[134579]|8[1-9]|9[1-9])`;
const country = String.raw`(?:\+?55[\s,;:*_|~()-]{0,4})?`;
const between = String.raw`[\s,;:*_|~()•·-]{0,4}`;
/** Without the area code, "95000, 3000" is two amounts. */
const close = String.raw`(?:[\s_|~-]{1,3}|[,;:*])`;
const left = String.raw`(?<!\d|\d[.,])`;
const year = String.raw`(?!(?:19|20)\d{2}(?!\d))`;
const shapes = [
  String.raw`${country}\(?${area}${between}9[\s,;:*_|~-]{0,3}\d{4}${between}\d{4}`,
  String.raw`9\d{4}${close}\d{4}`,
  // Four and four are also any two amounts: here the signs are close, or the area code is apart.
  String.raw`${country}\(?${area}(?:\)?\s{0,2}|[;:*_|~-])[2-5]\d{3}[;:*_|~-]?${year}\d{4}`,
  String.raw`${country}\(?${area}\)?\s{0,2}[2-5]\d{3}[\s,;:*_|~-]{1,3}${year}\d{4}`,
].map((shape) => new RegExp(String.raw`${left}${shape}(?!\d)`, "gu"));
/** A CPF: "000_111_222_33". */
const paper = /(?<!\d|\d[.,])\d{3}[_|~]\d{3}[_|~]\d{3}[_|~]\d{2}(?!\d)/gu;
/** "8,2,9,0,0,0,0,1,2,3,4": digit by digit, as grades are too. */
const spelled = /(?<!\d|\d[.,])\d(?:\s{0,2}[,;:*_|~]\s{0,2}\d(?!\d)){9,12}/gu;
const whole = new RegExp(String.raw`^(?:55)?${area}(?:9\d{8}|[2-5]\d{7})$`, "u");
const said =
  /(?<!\p{L})(?:tel|telefones?|fones?|cel|celular|whats|whatsapp|whatszap|zap|wpp|contato|n[uú]mero|lig\p{L}{1,4})(?!\p{L})[^\n]{0,24}$/iu;
const clue = 40;

/** "35, 95000, 3000": two round numbers are amounts. */
const round = /0\D+\d{3}0$/u;
const date =
  /(?<![\d./-])(?:0?[1-9]|[12]\d|3[01])([/.-])(?:0?[1-9]|1[0-2])\1(?:(?:19|20)\d{2}|\d{2})(?!\d|[./-]\d)/gu;

export function phones(text: string): Span[] {
  const open = text.replaceAll(date, (value) => "\u0000".repeat(value.length));
  const told = ({ start }: Span): boolean =>
    said.test(open.slice(Math.max(0, start - clue), start));
  return [
    ...spansOf(open, paper),
    ...shapes
      .flatMap((shape) => spansOf(open, shape))
      .filter((span) => told(span) || !round.test(open.slice(span.start, span.end))),
    ...spansOf(open, spelled).filter(
      (span) => told(span) && whole.test(open.slice(span.start, span.end).replaceAll(/\D/gu, "")),
    ),
  ];
}
