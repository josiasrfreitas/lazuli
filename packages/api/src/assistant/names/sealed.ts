/*
 * Stands a made-up word in the place of each code, so that the shapes of contacts and the reading
 * of names see one word there, and puts every code back where it was.
 */
import { aliasPattern, personKinds } from "../sources/contract.js";
import type { Span } from "./span.js";
import type { Codes, Cut } from "./unknown.js";

// Deseret letters: they read as letters, and no question of the school is written with them.
const person = "𐐀𐐨𐐨𐐨";
const other = "𐐁𐐩𐐩𐐩";
const foreign = /[\u{10400}-\u{1044F}]/gu;
export const hiddenContact = "[contato não localizado]";

const code = aliasPattern.source;
/** What `Aliases` writes after a code: only its own words and codes, never what was typed. */
const choices = String.raw`\[(?:${code}|\[Mesma pessoa nos papéis|\]|Escolha entre|Mesma pessoa nos papéis|e outras opções|sem correspondência como|consta como|${personKinds.join("|")}|TURMA|[\s,;])+\]`;
const sealed = new RegExp(
  String.raw`(?<![\p{L}\p{N}_])${code}(?:\s${choices})?|${choices}|\[contato não localizado\]`,
  "giu",
);
/** A code ends where a word does, so nothing typed may stay glued to it. */
const glued = new RegExp(String.raw`(${code})_+`, "giu");
const nobody = /^(?:\[contato|(?:DOCUMENTO|TURMA|REF|BUSCA|TERMO)_)/iu;

export function withoutSeals(text: string): string {
  return text.replaceAll(foreign, " ");
}
type Seal = Span & { value: string };
export class Sealed {
  readonly codes: Codes;
  private readonly seals: Seal[] = [];
  constructor(masked: string) {
    const text = masked.replaceAll(glued, "$1 ");
    let sealedText = "",
      cursor = 0;
    for (const { 0: value, index } of text.matchAll(sealed)) {
      sealedText += text.slice(cursor, index);
      const start = sealedText.length;
      sealedText += nobody.test(value) ? other : person;
      this.seals.push({ start, end: sealedText.length, value });
      cursor = index + value.length;
    }
    this.codes = { text: sealedText + text.slice(cursor), person, other };
  }
  private touching({ start, end }: Span): Seal[] {
    return this.seals.filter((seal) => seal.start < end && seal.end > start);
  }
  holds(span: Span): boolean {
    return this.touching(span).length > 0;
  }
  /** The cuts in order, each with the whole of every code it touches and none over another. */
  whole(cuts: Cut[]): Cut[] {
    const found: Cut[] = [];
    for (const cut of cuts) {
      const seals = this.touching(cut);
      const start = Math.min(cut.start, ...seals.map((seal) => seal.start));
      const end = Math.max(cut.end, ...seals.map((seal) => seal.end));
      const last = found.at(-1);
      if (last && start < last.end) {
        last.end = Math.max(last.end, end);
        last.contact ||= cut.contact;
      } else found.push({ start, end, contact: cut.contact });
    }
    return found;
  }
  /** A piece of the text with its codes back: each one is known by where it stands. */
  open(span: Span, show: (value: string) => string = (value) => value): string {
    const { text } = this.codes;
    let output = "",
      cursor = span.start;
    for (const seal of this.touching(span)) {
      output += text.slice(cursor, seal.start) + show(seal.value);
      cursor = seal.end;
    }
    return output + text.slice(cursor, span.end);
  }
}
