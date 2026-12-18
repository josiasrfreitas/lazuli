/*
 * The inverted rule, as a prototype: a word reaches the model only when it is known. What is hidden
 * becomes a neutral code, TERMO_001, which says nothing about it being a person, and is reported so
 * that a screen may show it and let the person release it. Nothing in production reads this file.
 */
import { contacts, type Span } from "./contacts.js";
import type { Lists } from "./lists.js";
import {
  beforePerson,
  goOn,
  personVerbs,
  places,
  plain,
  reaching,
  records,
  saintCities,
  saints,
  schoolWords,
} from "./words.js";

export type Person = { name: string; token: string };
export type Hidden = { literal: string; code: string; kind: "contact" | "term" };
export type Masked = { text: string; hidden: Hidden[]; corrected: [from: string, to: string][] };
export type Rule = { lists: Lists; people: readonly Person[]; released?: ReadonlySet<string> };

type State = "pass" | "doubtful" | "hidden" | "contact" | "person";
type Token = Span & { literal: string; word: string; state: State; person?: string; fix?: string };

const connectors = new Set(["de", "da", "do", "das", "dos"]);
const owners = new Set(["da", "do"]);
const toPerson = new Set(["pra", "pro", "para", "com", "p", "ao", "a"]);
const betweenVerb = new Set(["nao", "ja", "ainda", "nunca", "so", "tambem", "tb", "nem", "n"]);
const shortestFix = 5;

function oneApart(left: string, right: string): boolean {
  if (Math.abs(left.length - right.length) > 1 || left === right) return false;
  let start = 0;
  while (start < left.length && left[start] === right[start]) start++;
  const a = left.slice(start);
  const b = right.slice(start);
  return (
    a.slice(1) === b.slice(1) ||
    a.slice(1) === b ||
    a === b.slice(1) ||
    (a[0] === b[1] && a[1] === b[0] && a.slice(2) === b.slice(2))
  );
}
/** "matricla" → "matrícula": only towards a word of the school, never from a name of the census. */
function correction(word: string, lists: Lists): string | undefined {
  if (word.length < shortestFix || lists.named(word)) return undefined;
  for (const known of schoolWords)
    if (known.length >= shortestFix && oneApart(word, known)) return known;
  return undefined;
}
/** "aulinha", "muuuito": the plain word behind them, when the census has nobody called so. */
function behind(word: string, lists: Lists): boolean {
  if (lists.named(word)) return false;
  const single = word.replaceAll(/(\p{L})\1+/gu, "$1");
  if (single !== word && lists.reading(single) === "known" && !lists.named(single)) return true;
  const others = [
    word.replace(/e?s$/u, ""),
    word.replace(/s$/u, ""),
    word.replace(/^(?:re|des|pre)/u, ""),
  ];
  const whole = others.flatMap((other) => [other, other.replace(/a$/u, "o")]);
  if (word.length > shortestFix && whole.some((form) => lists.reading(form) === "known"))
    return true;
  const stem = /^(\p{L}{3,}?)(?:z?inh|z?ã?o?zinh)[oa]s?$/u.exec(word)?.[1];
  return (
    stem !== undefined &&
    endings.some((end) => lists.reading(stem + end) === "known") &&
    !endings.some((end) => lists.reading(stem + end) !== "known" && lists.named(stem + end))
  );
}
const endings = ["", "a", "o", "e"];
const codeLike =
  /^(?:\d{1,4}(?:h|hs|hrs?|min|mins|x|k|m|mil|am|pm|o|a|os|as|º|ª|ºs|ªs)?\d{0,2}|\p{L}{1,2}\d{1,3}|\p{L}\d\p{L})$/u;
function alone(word: string, { lists, released }: Rule): State {
  if (released?.has(word)) return "pass";
  if (/^\p{N}+$/u.test(word) || word.length === 1 || codeLike.test(word)) return "pass";
  const [, letters, digits] = /^(\p{L}+)(\d{1,4})$/u.exec(word) ?? [];
  const reading = lists.reading(letters && digits ? letters : word);
  if (reading === "hidden") return behind(word, lists) ? "pass" : "hidden";
  return reading === "known" ? "pass" : "doubtful";
}
/** "TDAH", "API": a few capitals inside a sentence that is not all in capitals. */
function acronym(literal: string, { text, lists }: { text: string; lists: Lists }): boolean {
  return /^\p{Lu}{2,5}$/u.test(literal) && /\p{Ll}{2}/u.test(text) && !lists.named(plain(literal));
}

function tokens(text: string, { rule, spans }: { rule: Rule; spans: Span[] }): Token[] {
  const feasts = new Set(
    [...text.matchAll(saints), ...text.matchAll(saintCities)].map(
      (match) => match.index + match[0].length - match[1]!.length,
    ),
  );
  const found: Token[] = [];
  for (const match of text.matchAll(/[\p{L}\p{M}\p{N}ºª]+/gu)) {
    const start = match.index;
    const end = start + match[0].length;
    const word = plain(match[0]);
    const inside = spans.some((span) => start < span.end && end > span.start);
    const free = feasts.has(start) || acronym(match[0], { text, lists: rule.lists });
    const state = inside ? "contact" : free ? "pass" : alone(word, rule);
    found.push({ start, end, literal: match[0], word, state });
  }
  return found;
}

/** The words of one registered person, from the longest way of saying the name to the first name. */
function ways(name: string): string[][] {
  const words = plain(name).match(/\p{L}+/gu) ?? [];
  const [first, ...rest] = words;
  if (!first) return [];
  const starts = words.map((_, index) => words.slice(0, words.length - index));
  return [...starts, ...rest.filter((word) => !connectors.has(word)).map((word) => [first, word])];
}
function markPeople(list: Token[], people: readonly Person[]): void {
  const options = people
    .flatMap(({ name, token }) => ways(name).map((way) => ({ way, token })))
    .sort((left, right) => right.way.length - left.way.length);
  for (let index = 0; index < list.length; index++) {
    const match = options.find(({ way }) =>
      way.every((word, offset) => list[index + offset]?.word === word),
    );
    if (!match) continue;
    for (const token of list.slice(index, index + match.way.length)) {
      token.state = "person";
      token.person = match.token;
    }
    index += match.way.length - 1;
  }
}

const isName = (token: Token | undefined): boolean =>
  token?.state === "hidden" || token?.state === "person";
const isCapital = (literal: string): boolean => /^\p{Lu}\p{Ll}/u.test(literal);

class Reader {
  constructor(
    private readonly text: string,
    private readonly list: Token[],
    private readonly lists: Lists,
  ) {}
  /** The token beside this one, when only spaces or a hyphen stand between them. */
  private beside(index: number, step: 1 | -1): Token | undefined {
    const here = this.list[index];
    const other = this.list[index + step];
    if (!here || !other) return undefined;
    const [left, right] = step === 1 ? [here, other] : [other, here];
    return /^[\s-]*$/u.test(this.text.slice(left.end, right.start)) ? other : undefined;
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
    const word = this.wordAt(index);
    const back = [-1, -2, -3].map((step) => this.list[index + step]?.word ?? "");
    const [near = "", next = "", far = ""] = back;
    const article = near === "a" || near === "o";
    const toward = article ? next : near;
    const verb = article ? far : next;
    if (toPerson.has(toward) && reaching.has(verb) && this.lists.first(word)) return true;
    return owners.has(near) && records.has(next);
  }
  /** "o Franco pagou": a capital where a sentence does not ask for one. */
  private proper(index: number): boolean {
    const token = this.list[index];
    if (!token || !isCapital(token.literal) || places.has(token.word)) return false;
    const before = this.text.slice(0, token.start);
    return /[\p{Ll}\p{N},;)]["'“]?\s+["'“]?$/u.test(before);
  }
  private wordAt(index: number): string {
    return this.list[index]?.word ?? "";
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
    const word = this.wordAt(index);
    if (isName(before)) return true;
    if (before && connectors.has(before.word) && this.lists.closes(word))
      return isName(this.beside(index - 1, -1));
    if (before?.state === "doubtful" && this.lists.opens(before.word)) return true;
    if (!this.lists.opens(word)) return false;
    const after = this.beside(index, 1);
    return isName(after) || after?.state === "doubtful";
  }
  /** "Pedro Novo": a capital in the middle of a sentence goes on with the name before it. */
  private goesOn(index: number): boolean {
    const here = this.list[index];
    const before = this.beside(index, -1);
    return Boolean(
      here &&
      before &&
      isName(before) &&
      isCapital(here.literal) &&
      isCapital(before.literal) &&
      !schoolWords.has(here.word),
    );
  }
  private hides(index: number): boolean {
    const token = this.list[index];
    if (!token) return false;
    if (token.state === "doubtful")
      return [this.cued, this.acts, this.besideName, this.reached, this.proper].some((clue) =>
        clue.call(this, index),
      );
    if (token.state !== "pass" || connectors.has(token.word)) return false;
    const follows = this.lists.follows(token.word) && isName(this.beside(index, -1));
    return follows || this.leads(index) || this.goesOn(index) || this.initial(index);
  }
  /** "marco silva": a known word that many are called, right before a surname. */
  private leads(index: number): boolean {
    const { word = "" } = this.list[index] ?? {};
    const after = this.beside(index, 1);
    return (
      this.lists.opens(word) &&
      !goOn.has(word) &&
      !beforePerson.has(word) &&
      isName(after) &&
      this.lists.closes(after?.word ?? "")
    );
  }
  private initial(index: number): boolean {
    const token = this.list[index];
    if (!token || !/^\p{Lu}$/u.test(token.literal)) return false;
    return isName(this.beside(index, -1)) && this.text[token.end] === ".";
  }
  /** Until nothing changes: "ana clara dias" needs the second word before the third. */
  settle(): void {
    for (let again = true; again;) {
      const found = this.list.filter((_, index) => this.hides(index));
      for (const token of found) token.state = "hidden";
      again = found.length > 0;
    }
  }
  /** Spans that are one thing: a registered person, or a whole run of what is hidden. */
  groups(): Token[][] {
    const groups: Token[][] = [];
    for (const [index, token] of this.list.entries()) {
      if (token.state === "pass" || token.state === "doubtful") continue;
      const last = groups.at(-1);
      if (last && this.joins(last, index)) last.push(...this.link(index), token);
      else groups.push([token]);
    }
    return groups;
  }
  private link(index: number): Token[] {
    const before = this.list[index - 1];
    return before && connectors.has(before.word) && before.state === "pass" ? [before] : [];
  }
  private joins(group: Token[], index: number): boolean {
    const token = this.list[index]!;
    const last = group.at(-1)!;
    const before = this.list[index - 1];
    if (token.state === "contact" || last.state === "contact")
      return token.state === last.state && before === last;
    if (before === last && this.beside(index, -1)) return true;
    return Boolean(
      before &&
      connectors.has(before.word) &&
      this.list[index - 2] === last &&
      this.beside(index, -1) &&
      this.beside(index - 1, -1) &&
      this.lists.closes(token.word),
    );
  }
}

export class Hider {
  private readonly codes = new Map<string, string>();
  constructor(private readonly rule: Rule) {}
  private code(literal: string): string {
    const key = plain(literal);
    const code = this.codes.get(key) ?? `TERMO_${String(this.codes.size + 1).padStart(3, "0")}`;
    this.codes.set(key, code);
    return code;
  }
  mask(original: string): Masked {
    // "2ª" stays as it was written.
    const text = original
      .split(/([ªº])/u)
      .map((piece) => (/[ªº]/u.test(piece) ? piece : piece.normalize("NFKC")))
      .join("");
    const spans = contacts(text);
    const list = tokens(text, { rule: this.rule, spans });
    const corrected: Masked["corrected"] = [];
    for (const token of list) {
      if (token.state !== "hidden") continue;
      const fix = correction(token.word, this.rule.lists);
      if (!fix) continue;
      token.state = "pass";
      token.fix = fix;
      corrected.push([token.literal, fix]);
    }
    markPeople(
      list.filter((token) => token.state !== "contact"),
      this.rule.people,
    );
    const reader = new Reader(text, list, this.rule.lists);
    reader.settle();
    const hidden: Hidden[] = [];
    const cuts = list
      .filter((token) => token.fix && token.state === "pass")
      .map((token) => ({ start: token.start, end: token.end, put: token.fix ?? "" }));
    for (const group of reader.groups()) {
      const around =
        group[0]!.state === "contact"
          ? spans.filter((span) => span.start < group.at(-1)!.end && span.end > group[0]!.start)
          : group;
      const start = Math.min(...around.map((span) => span.start), group[0]!.start);
      const end = Math.max(...around.map((span) => span.end), group.at(-1)!.end);
      const person = group[0]!.person;
      if (person && group.every((token) => token.person === person)) {
        cuts.push({ start, end, put: person });
        continue;
      }
      const literal = text.slice(start, end);
      const kind = group[0]!.state === "contact" ? "contact" : "term";
      const code = kind === "contact" ? "[contato não localizado]" : this.code(literal);
      hidden.push({ literal, code, kind });
      cuts.push({ start, end, put: code });
    }
    let output = "";
    let cursor = 0;
    for (const { start, end, put } of cuts.sort((left, right) => left.start - right.start)) {
      output += text.slice(cursor, start) + put;
      cursor = end;
    }
    return { text: output + text.slice(cursor), hidden, corrected };
  }
}
