/* What reaches or finds a person, by its shape: none of it may ever be released. */
import { addresses } from "./addresses.js";
import { documents } from "./documents.js";
import { phones } from "./phones.js";
import { digitWord, spansOf, type Span } from "./span.js";

// Every repetition has a limit, so that a hostile text costs nothing.
const piece = String.raw`[^\s<>()\[\],;@]{1,80}`;
const at = String.raw`(?:\s?@\s?|\s?[(\[]\s?(?:arroba|at|@)\s?[)\]]\s?|\s+arroba\s+)`;
const network = "instagram|insta|facebook|tiktok|telegram|twitter|linkedin|threads|discord|skype";
const shapes = [
  new RegExp(String.raw`${piece}@${piece}`, "gu"),
  // "joana @ exemplo.com", "joana (arroba) exemplo.com", "joana @ exemplo . com"
  new RegExp(String.raw`${piece}${at}${piece}\.${piece}`, "giu"),
  new RegExp(
    String.raw`${piece}${at}${piece}\s{0,3}\.\s{0,3}(?:com|net|org|edu|gov|br)(?!\p{L})(?:\s{0,3}\.\s{0,3}br(?!\p{L}))?`,
    "giu",
  ),
  // "joana@ gmail": only a known house, since "meta@ 20" is written too.
  new RegExp(
    String.raw`${piece}\s{0,3}@\s{0,3}(?:gmail|hotmail|outlook|yahoo|icloud|live|uol|bol|terra)(?!\p{L})`,
    "giu",
  ),
  // "instagram joana_silva", "insta é joana.silva", "o insta da joana é joana_silva"
  new RegExp(
    String.raw`(?<!\p{L})(?:${network})(?:\s(?:d[aeo]s?|del[ae])(?:\s\p{L}{1,20}){1,3}(?=\s{0,2}(?:[:=]|\s(?:é|eh)(?!\p{L}))))?(?:\s{0,2}(?:[:=-]|\s(?:é|eh|del[ae])(?!\p{L}))){0,3}\s{0,3}(?<!\p{L})((?=[\p{N}_.]{0,30}\p{L})[\p{L}\p{N}_]{1,30}(?:[_.][\p{L}\p{N}_]{1,30}){1,5})`,
    "giu",
  ),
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
    ...phones(text),
    ...documents(text),
    ...addresses(text),
  ];
}
/** "instagram: joanasilva": an unknown word right after the network is the page of somebody. */
export const pageBefore = new RegExp(
  String.raw`(?<!\p{L})(?:${network})(?:\s+(?:é|eh|del[ae])){0,2}\s{0,3}[:=-]?\s{1,3}$`,
  "iu",
);
