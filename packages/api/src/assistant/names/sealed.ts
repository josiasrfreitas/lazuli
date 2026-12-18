/*
 * Stands a made-up word in the place of each code, so that the shapes of contacts and the reading
 * of names see one word there, and puts every code back where it was.
 */
import { aliasPattern, personKinds } from "../sources/contract.js";
import type { Codes } from "./unknown.js";

// Deseret letters: they read as letters, and no question of the school is written with them.
const person = "𐐀𐐨𐐨𐐨";
const other = "𐐁𐐩𐐩𐐩";
const foreign = /[\u{10400}-\u{1044F}]/gu;
const anySeal = new RegExp(`${person}|${other}`, "gu");
export const hiddenContact = "[contato não localizado]";

const code = aliasPattern.source;
/** What `Aliases` writes after a code: only its own words and codes, never what was typed. */
const choices = String.raw`\[(?:${code}|\[Mesma pessoa nos papéis|\]|Escolha entre|Mesma pessoa nos papéis|e outras opções|sem correspondência como|consta como|${personKinds.join("|")}|TURMA|[\s,;])+\]`;
const sealed = new RegExp(
  String.raw`(?<![\p{L}\p{N}_])${code}(?:\s${choices})?|${choices}|\[contato não localizado\]`,
  "giu",
);
const nobody = /^(?:\[contato|(?:DOCUMENTO|TURMA|REF|BUSCA|TERMO)_)/iu;

export function withoutSeals(text: string): string {
  return text.replaceAll(foreign, " ");
}
export class Sealed {
  readonly codes: Codes;
  private readonly taken: string[] = [];
  private opened = 0;
  constructor(masked: string) {
    const text = masked.replaceAll(sealed, (value) => {
      this.taken.push(value);
      return nobody.test(value) ? other : person;
    });
    this.codes = { text, person, other };
  }
  /** Puts back the codes of the next piece; the pieces have to come in the order of the text. */
  open(piece: string, show: (value: string) => string = (value) => value): string {
    return piece.replaceAll(anySeal, () => show(this.taken[this.opened++] ?? ""));
  }
}
