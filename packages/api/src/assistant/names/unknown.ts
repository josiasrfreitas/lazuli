/*
 * The inverted rule: a word reaches the model only when it is known. It runs on a question whose
 * registered people already became codes, so it can only hide more. What it hides is reported, for
 * the screen to show and the person to release.
 */
import { acronym, alone } from "./alone.js";
import { contacts } from "./contacts.js";
import { issuer } from "./documents.js";
import type { Lists } from "./lists.js";
import { Reader, type Token } from "./reader.js";
import { spansOf, type Span } from "./span.js";
import { plain, saintCities, saints } from "./words.js";

/** A span to take out; a contact, a document or an address may never be released. */
export type Cut = Span & { contact: boolean };
/** A code already in the text: a person is a neighbour that makes a surname, the rest is not. */
export type Codes = { text: string; person: string; other: string };

/** The end of a feast or of a city that carries the name of a saint. */
function feasts(text: string): Set<number> {
  return new Set(
    [...text.matchAll(saints), ...text.matchAll(saintCities)].map(
      (match) => match.index + match[0].length,
    ),
  );
}
function merged(spans: Span[]): Span[] {
  const whole: Span[] = [];
  for (const span of spans.toSorted((left, right) => left.start - right.start)) {
    const last = whole.at(-1);
    if (last && span.start <= last.end) last.end = Math.max(last.end, span.end);
    else whole.push({ ...span });
  }
  return whole;
}
export function unknownIn({ text, person, other }: Codes, lists: Lists): Cut[] {
  // The number may be gone already, and its "SSP/AL" still there.
  const issued = new RegExp(String.raw`${other}\s{0,2}[-/]?\s{0,2}(${issuer})(?!\p{L})`, "giu");
  const reach = merged([...contacts(text), ...spansOf(text, issued)]);
  const free = feasts(text);
  const coded = { [person]: "person", [other]: "other" } as const;
  function state(token: Omit<Token, "state">): Token["state"] {
    if (reach.some((span) => token.start < span.end && token.end > span.start)) return "contact";
    const code = coded[token.literal];
    if (code) return code;
    return free.has(token.end) || acronym(token.literal, { text, lists })
      ? "pass"
      : alone(token.word, lists);
  }
  const tokens = Array.from(text.matchAll(/[\p{L}\p{M}\p{N}ºª]+/gu), ({ 0: literal, index }) => {
    const token = { start: index, end: index + literal.length, literal, word: plain(literal) };
    return { ...token, state: state(token) };
  });
  return [
    ...reach.map((span) => ({ ...span, contact: true })),
    ...new Reader({ text, tokens, lists }).names().map((span) => ({ ...span, contact: false })),
  ].toSorted((left, right) => left.start - right.start);
}
