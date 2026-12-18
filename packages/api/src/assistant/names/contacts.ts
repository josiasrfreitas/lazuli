/* What reaches or finds a person, by its shape: none of it may ever be released. */
import { addresses } from "./addresses.js";
import { documents } from "./documents.js";
import { digitWord, spansOf, type Span } from "./span.js";

// Every repetition has a limit, so that a hostile text costs nothing.
const piece = String.raw`[^\s<>()\[\],;@]{1,80}`;
const at = String.raw`(?:\s?@\s?|\s?[(\[]\s?(?:arroba|at|@)\s?[)\]]\s?|\s+arroba\s+)`;
const shapes = [
  new RegExp(String.raw`${piece}@${piece}`, "gu"),
  // "joana @ exemplo.com", "joana (arroba) exemplo.com"
  new RegExp(String.raw`${piece}${at}${piece}\.${piece}`, "giu"),
  // "joana arroba exemplo ponto com"
  new RegExp(
    String.raw`(?:${piece}\s+(?:ponto|underline|tra[cç]o)\s+)?${piece}\s+arroba\s+${piece}(?:\s+ponto\s+${piece}){0,3}`,
    "giu",
  ),
  /(?<![\p{L}\p{N}@])@[\p{L}\p{N}_.]{1,60}/gu,
  /\b(?:https?:\/\/|www\.)\S+/giu,
  // A page of somebody: a site followed by what comes after the bar.
  /(?<![\p{L}\p{N}.-])(?:[\p{L}\p{N}-]{1,40}\.){1,3}(?:com|net|org|br|me|io|app|bio|ee)\/\S+/giu,
  // Six spoken digits or more: people count to three, not to six.
  new RegExp(
    String.raw`(?<!\p{L})(?:${digitWord})(?:[\s,.-]+(?:(?:e|ponto|tra[cç]o|barra|d[ií]gito)\s+)?(?:${digitWord})(?!\p{L})){5,}`,
    "giu",
  ),
];
const kept =
  /(?<![\d./-])(?:\d{4}-\d{2}-\d{2}|\d{1,2}([/-])\d{1,2}\1(?:\d{4}|\d{2})|R\$\s*[\d.]+(?:,\d{2})?|(?:\d{1,3}(?:\.\d{3})+|\d+),\d{1,2})(?!\d|[./-]\d)/giu;
const number = /\+?\(?\d(?:[\s()./•·∙‧・●‐‑‒–—-]{0,4}\d){6,}/gu;
/** Years, semesters, months or thousands in a row: long, and nobody's. */
const ordinary = new RegExp(
  [
    String.raw`(?:(?:19|20)\d{2}(?:[./][12])?[\s/–-]*){2,}`,
    String.raw`(?:\d{1,2}\s*[/–-]\s*\d{1,2}[\s–-]+)+\d{1,2}\s*[/–-]\s*\d{1,2}`,
    String.raw`(?:\d{1,2}/(?:19|20)\d{2}[\s–-]*){2,}`,
    String.raw`\d{1,3}\.\d{3}(?:\s+\d{1,3}\.\d{3})+`,
  ]
    .map((shape) => `^${shape}$`)
    .join("|"),
  "u",
);

function numbers(text: string): Span[] {
  const open = text.replaceAll(kept, (value) => "\u0000".repeat(value.length));
  return spansOf(open, number).filter(
    ({ start, end }) => !ordinary.test(open.slice(start, end).trim()),
  );
}
export function contacts(text: string): Span[] {
  return [
    ...shapes.flatMap((shape) => spansOf(text, shape)),
    ...numbers(text),
    ...documents(text),
    ...addresses(text),
  ];
}
