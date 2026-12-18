/* Streets, buildings and house numbers, found by their shape before any word is read. */
import { digitWord, type Span } from "./span.js";
import { chatWords, neverNames, plain, schoolWords } from "./words.js";

const road = String.raw`rua|avenida|av\.?|travessa|trav\.?|tv\.|alameda|pra[cç]a|p[cç]a?\.?|ladeira|estrada|rodovia|rod\.?|beco|viela|largo`;
const estate = String.raw`condom[ií]nio|cond\.?|residencial|res\.?|edif[ií]cio|edf\.?|ed\.?|loteamento|lot\.?|conjunto|conj\.?|s[ií]tio|povoado|bairro|vila`;
const street = `${road}|${estate}`;
const part = String.raw`(?:n[uú]mero|n[º°.]?(?!\p{L})|quadra|qd\.?|lote|lt\.?|bloco|bl\.?|apto\.?|apartamento|ap\.?|casa|andar|sala|km|torre)`;
const tail = String.raw`(?:[\s,]*(?:${part}\s*(?:(?:${digitWord})(?:\s+(?:e\s+)?(?:${digitWord}|cem|cento))*|[\p{L}\d]{1,5})(?!\p{L})|\d{1,5}(?:\s*[-/]?\s*[a-zA-Z](?!\p{L}))?(?!\d)))`;
const address = new RegExp(
  String.raw`(?<!\p{L})(?:${street}|r\.?(?=\s+d[aeo]s?\s)|r\.(?=\s*\p{L}))(?!\p{L})((?:\s+[\p{L}\p{M}.]+){0,7}?)(${tail}+)`,
  "giu",
);
const named = new RegExp(
  String.raw`(?<!\p{L})(?:[Rr]ua|[Aa]venida|[Aa]v\.|[Tt]ravessa|[Aa]lameda|[Pp]ra[cç]a|[Ll]adeira|[Ee]strada|[Rr]odovia|[Cc]ondom[ií]nio|[Rr]esidencial|[Ee]dif[ií]cio|[Ll]oteamento|[Cc]onjunto|[Bb]airro|R\.)((?:\s+(?:d[aeo]s?\s+)?\p{Lu}[\p{L}\p{M}.]*)+)${tail}*`,
  "gu",
);
/** "quadra b casa 12": two of them in a row need no street. */
const parts = new RegExp(
  String.raw`(?<!\p{L})${part}\s+[\p{L}\d]{1,4}(?!\p{L})(?:[\s,]+${part}\s+[\p{L}\d]{1,4}(?!\p{L}))+`,
  "giu",
);
/** "mora na rua boa vista": what follows is the street, though it has no number. */
const home = new RegExp(
  String.raw`(?<!\p{L})(?:mor[aeo]\p{L}*|resid\p{L}+|endere[cç]o|entreg\p{L}+)(?:\s+\p{L}{1,6}){0,2}?\s+((?:${road})(?:\s+[\p{L}\p{M}]+){1,4})`,
  "giu",
);
/** "rua das flores": a street named after something, unless it only says where. */
const after = new RegExp(String.raw`(?<!\p{L})(?:${road})\s+d[aeo]s?\s+([\p{L}\p{M}]+)`, "giu");
const landmarks = new Set(
  "escola frente esquina lado casa igreja padaria praia mercado shopping cima baixo tras gente alimentacao centro cidade festa curso faculdade colegio secretaria".split(
    " ",
  ),
);
/** "r. kauê": where a sentence would say "rua"; after a name it is an initial. */
const shortRoad = String.raw`(?<=(?:^|[,;:(\n]|(?<!\p{L})(?:na|a|da|em|mora|endere[cç]o|é|fica))\s{0,2})r\.`;
const honours =
  "d[aeo]s?|doutora?|dra?|dom|dona|prof|professora?|coronel|cel|general|gen|capit[aã]o|major|padre|pe|presidente|pres|senador|sen|governador|gov|deputado|dep|prefeito|vereador|desembargador|des|comendador|almirante|marechal|s[aã]o|santo|santa";
/** "avenida fernandes lima": a name right after a street is the street, with or without a number. */
export const streetBefore = new RegExp(
  String.raw`(?<![\p{L}\p{N}])(?:${road}|condom[ií]nio|residencial|edif[ií]cio|loteamento|bairro|tv|edf\.?|(?:ed|cond|res|lot|conj)\.|${shortRoad})(?:\s+(?:${honours})\.?){0,3}\s+$`,
  "iu",
);
/** The number of a street found by the name before it. */
export const houseNumber = /^,?\s{1,3}(?:n[º°.]?\s{0,2})?\d{1,5}(?![\p{L}\d]|[.,:/]\d)/iu;
/** Between a street and its number there is a name, not a sentence. */
const sentence =
  /(?:^|\s)(?:e|que|t[aá]|est[aá]|foi|com|pra|para|por|em|no|na|n[aã]o|os|as|o|a|é|tem|ficou|teve|mais)(?=\s|$)/iu;

const asSpan = (match: RegExpExecArray): Span => ({
  start: match.index,
  end: match.index + match[0].length,
});
function numbered(text: string): Span[] {
  return [...text.matchAll(address)]
    .filter(([, name]) => name && !sentence.test(name))
    .map((match) => asSpan(match));
}
const usual = (word: string): boolean =>
  [schoolWords, chatWords, neverNames].some((list) => list.has(word));
function capitalized(text: string): Span[] {
  return [...text.matchAll(named)]
    .filter(([, name = ""]) =>
      plain(name)
        .match(/\p{L}{3,}/gu)
        ?.some((word) => !usual(word)),
    )
    .map((match) => asSpan(match));
}
function namedAfter(text: string): Span[] {
  return [...text.matchAll(after)]
    .filter(([, name = ""]) => !landmarks.has(plain(name)))
    .map((match) => asSpan(match));
}
function homes(text: string): Span[] {
  return [...text.matchAll(home)].flatMap((match) => {
    const whole = match[1] ?? "";
    const stop = sentence.exec(whole)?.index ?? whole.length;
    const words = plain(whole.slice(0, stop)).split(/\s+/u).slice(1);
    const start = match.index + match[0].length - whole.length;
    return words.some((word) => word.length > 2 && !landmarks.has(word))
      ? [{ start, end: start + stop }]
      : [];
  });
}
export function addresses(text: string): Span[] {
  return [
    ...numbered(text),
    ...capitalized(text),
    ...[...text.matchAll(parts)].map((match) => asSpan(match)),
    ...namedAfter(text),
    ...homes(text),
  ];
}
