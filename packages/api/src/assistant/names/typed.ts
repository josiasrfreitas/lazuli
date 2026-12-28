/* The question as the rules read it: one way to write each digit, and no code of ours in it. */
import { aliasPattern } from "../sources/contract.js";

/** Soft hyphens, zero-width marks and the frame of a keycap: they only split what is read. */
const unseen = /[\u{AD}\u{200B}-\u{200F}\u{2060}\u{FEFF}]|\u{FE0F}|\u{20E3}/gu;
const foreignDigit = /(?![0-9])\p{Nd}/gu;
const anyDigit = /^\p{Nd}$/u;
const ten = 10;
const typedCode = new RegExp(aliasPattern.source, "giu");

/** Every script has its ten digits in a row, from zero on. */
function ascii(digit: string): string {
  const code = digit.codePointAt(0) ?? 0;
  let before = 0;
  while (anyDigit.test(String.fromCodePoint(code - before - 1))) before++;
  return String(before % ten);
}
/** "TERMO_001" typed by somebody becomes "TERMO 001": only the server writes codes. */
export function readable(text: string): string {
  return text
    .normalize("NFKC")
    .replaceAll(unseen, "")
    .replaceAll(foreignDigit, ascii)
    .replaceAll(typedCode, (code) => code.replaceAll("_", " "));
}
