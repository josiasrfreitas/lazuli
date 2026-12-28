import type { State } from "./alone.js";
import type { Lists } from "./lists.js";
import type { Span } from "./span.js";
import {
  beforePerson,
  goOn,
  kin,
  neverNames,
  personVerbs,
  places,
  reaching,
  records,
  schoolWords,
} from "./words.js";

export type Token = Span & { literal: string; word: string; state: State };

const connectors = new Set(["de", "da", "do", "das", "dos"]);
const owners = new Set(["da", "do"]);
const toPerson = new Set(["pra", "pro", "para", "com", "p", "ao", "a"]);
const betweenVerb = new Set(["nao", "ja", "ainda", "nunca", "so", "tambem", "tb", "nem", "n"]);

const isName = (token: Token | undefined): boolean =>
  token?.state === "hidden" || token?.state === "person";
const isCapital = (literal: string): boolean => /^\p{Lu}\p{Ll}/u.test(literal);

/** Reads each word beside the others: a doubtful one is a name when something says so. */
export class Reader {
  private readonly text: string;
  private readonly list: Token[];
  private readonly lists: Lists;
  constructor({ text, tokens, lists }: { text: string; tokens: Token[]; lists: Lists }) {
    this.text = text;
    this.list = tokens;
    this.lists = lists;
  }
  /** The token beside this one, when only spaces, a hyphen or an underscore stand between them. */
  private beside(index: number, step: 1 | -1): Token | undefined {
    const here = this.list[index];
    const other = this.list[index + step];
    if (!here || !other) return undefined;
    const [left, right] = step === 1 ? [here, other] : [other, here];
    return /^[\s_-]*$/u.test(this.text.slice(left.end, right.start)) ? other : undefined;
  }
  private wordAt(index: number): string {
    return this.list[index]?.word ?? "";
  }
  private cued(index: number): boolean {
    const previous = this.beside(index, -1);
    if (!previous) return false;
    if (beforePerson.has(previous.word)) return true;
    const owner = connectors.has(previous.word) ? this.beside(index - 1, -1) : undefined;
    return Boolean(owner && beforePerson.has(owner.word) && this.lists.first(this.wordAt(index)));
  }
  /** "liga pra clara", "boletim do prado". */
  private reached(index: number): boolean {
    const before = this.list.slice(0, index).toReversed();
    const [near = "", next = "", far = ""] = before.map(({ word }) => word);
    const [toward, verb] = near === "a" || near === "o" ? [next, far] : [near, next];
    if (toPerson.has(toward) && reaching.has(verb) && this.lists.first(this.wordAt(index)))
      return true;
    return owners.has(near) && records.has(next);
  }
  /** "o Franco pagou": a capital where a sentence does not ask for one. */
  private proper(index: number): boolean {
    const token = this.list[index];
    if (!token || !isCapital(token.literal) || places.has(token.word)) return false;
    return /[\p{Ll}\p{N},;)]["'“]?\s+["'“]?$/u.test(this.text.slice(0, token.start));
  }
  private acts(index: number): boolean {
    if (connectors.has(this.beside(index, -1)?.word ?? "")) return false;
    let next = this.beside(index, 1);
    for (let step = index + 1; next && betweenVerb.has(next.word); step++)
      next = this.beside(step, 1);
    return Boolean(next && personVerbs.has(next.word));
  }
  private besideName(index: number): boolean {
    const before = this.beside(index, -1);
    if (isName(before)) return true;
    if (before?.state === "doubtful" && this.lists.opens(before.word)) return true;
    if (!this.lists.opens(this.wordAt(index))) return false;
    const after = this.beside(index, 1);
    return isName(after) || after?.state === "doubtful";
  }
  /** "marina da luz", "clara dos passos": the particle of a surname and the word it brings. */
  private afterParticle(index: number): boolean {
    const word = this.wordAt(index);
    if (!connectors.has(this.beside(index, -1)?.word ?? "")) return false;
    if (!this.lists.closes(word) || !this.lists.follows(word)) return false;
    if ([neverNames, beforePerson, places].some((list) => list.has(word))) return false;
    const before = this.beside(index - 1, -1);
    return isName(before) || (before?.state === "doubtful" && this.lists.opens(before.word));
  }
  /** "clara" in "clara da luz", once the surname was found. */
  private beforeParticle(index: number): boolean {
    return (
      this.lists.opens(this.wordAt(index)) &&
      connectors.has(this.beside(index, 1)?.word ?? "") &&
      this.beside(index + 1, 1)?.state === "hidden" &&
      this.lists.closes(this.wordAt(index + 2))
    );
  }
  /** "Pedro Novo": a capital in the middle of a sentence goes on with the name before it. */
  private goesOn(index: number): boolean {
    const here = this.list[index];
    const before = this.beside(index, -1);
    if (!here || !before || schoolWords.has(here.word)) return false;
    return isName(before) && isCapital(here.literal) && isCapital(before.literal);
  }
  /** "marco silva": a known word that many are called, right before a surname. */
  private leads(index: number): boolean {
    const word = this.wordAt(index);
    const after = this.beside(index, 1);
    if (!this.lists.opens(word) || goOn.has(word) || beforePerson.has(word)) return false;
    return isName(after) && this.lists.closes(after?.word ?? "");
  }
  private initial(index: number): boolean {
    const token = this.list[index];
    if (!token || !/^\p{Lu}$/u.test(token.literal)) return false;
    return isName(this.beside(index, -1)) && this.text[token.end] === ".";
  }
  private hides(index: number): boolean {
    const token = this.list[index];
    if (token?.state === "doubtful") return this.named(index);
    if (token?.state === "acronym") return this.surname(index);
    return token?.state === "pass" && !connectors.has(token.word) && this.drawn(index);
  }
  /** "João ZYLB", "a mãe do KWAN", "o KWAN deve": capitals nobody knows, said of a person. */
  private surname(index: number): boolean {
    return this.afterPerson(index) || this.acts(index) || this.beside(index, 1)?.word === "deve";
  }
  private afterPerson(index: number): boolean {
    const previous = this.beside(index, -1);
    if (!previous) return false;
    if (isName(previous) || beforePerson.has(previous.word)) return true;
    if (owners.has(previous.word)) return kin.has(this.beside(index - 1, -1)?.word ?? "");
    return previous.state === "doubtful" && this.lists.opens(previous.word);
  }
  /** A doubtful word, with any clue that it names somebody here. */
  private named(index: number): boolean {
    return (
      this.cued(index) ||
      this.acts(index) ||
      this.besideName(index) ||
      this.afterParticle(index) ||
      this.beforeParticle(index) ||
      this.reached(index) ||
      this.proper(index)
    );
  }
  /** A known word that the name beside it takes along. */
  private drawn(index: number): boolean {
    const token = this.list[index];
    if (!token) return false;
    return (
      (this.lists.follows(token.word) && isName(this.beside(index, -1))) ||
      this.afterParticle(index) ||
      this.leads(index) ||
      this.goesOn(index) ||
      this.initial(index)
    );
  }
  /** Until nothing changes: "ana clara dias" needs the second word before the third. */
  private settle(): void {
    for (let again = true; again;) {
      const found = this.list.filter((_token, index) => this.hides(index));
      for (const token of found) token.state = "hidden";
      again = found.length > 0;
    }
  }
  private joins(last: Token, index: number): boolean {
    const before = this.list[index - 1];
    if (!this.beside(index, -1)) return false;
    if (before === last) return true;
    return (
      connectors.has(before?.word ?? "") &&
      this.beside(index - 1, -1) === last &&
      this.lists.closes(this.wordAt(index))
    );
  }
  /** Where each name is, whole, with the particles inside it. */
  names(): Span[] {
    this.settle();
    const spans: Span[] = [];
    let last: Token | undefined;
    for (const [index, token] of this.list.entries()) {
      if (token.state !== "hidden") continue;
      const open = spans.at(-1);
      if (open && last && this.joins(last, index)) open.end = token.end;
      else spans.push({ start: token.start, end: token.end });
      last = token;
    }
    return spans;
  }
}
