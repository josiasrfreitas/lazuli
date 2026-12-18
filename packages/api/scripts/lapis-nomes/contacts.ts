/* Contacts, documents and addresses, found by their shape before any word is read. */
import { chatWords, neverNames, plain, schoolWords } from "./words.js";

export type Span = { start: number; end: number };

const digitWord =
  "zero|uma?|dois|duas|tr[eê]s|quatro|cinco|seis|meia|sete|oito|nove|dez|onze|doze|treze|quatorze|catorze|quinze|dezesseis|dezessete|dezoito|dezenove|vinte|trinta|quarenta|cinquenta|sessenta|setenta|oitenta|noventa";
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
  // The number after the name of its document, however short, with who issued it.
  /\b(?:cpf|cnpj|rg|identidade|cnh|passaporte|ctps|pis|nis|t[ií]tulo)\b[^\d\n,;?!]{0,24}?([\p{L}]{0,3}\d[\p{L}\d./-]{3,}\d(?:\s*[-/]?\s*(?:ssp|sds|sesp|detran|pc|pm)(?:\s*[-/]?\s*[a-z]{2}\b)?)?)/giu,
  /\b(?:conta|c\/c|cc|ag[eê]ncia|ag|chave)\b[^\d\n,;?!]{0,16}?(\d{3,12}-[\dxX]|\d{5,12})(?!\p{N})/giu,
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

const road = String.raw`rua|avenida|av\.?|travessa|trav\.?|tv\.?|alameda|pra[cç]a|p[cç]a?\.?|ladeira|estrada|rodovia|rod\.?|beco|viela|largo`;
const estate = String.raw`condom[ií]nio|cond\.?|residencial|res\.?|edif[ií]cio|ed\.?|loteamento|lot\.?|conjunto|conj\.?|s[ií]tio|povoado|bairro|vila`;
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
/** Between a street and its number there is a name, not a sentence. */
const sentence =
  /(?:^|\s)(?:e|que|t[aá]|est[aá]|foi|com|pra|para|por|em|no|na|n[aã]o|os|as|o|a|é|tem|ficou|teve|mais)(?=\s|$)/iu;

export function contacts(text: string): Span[] {
  const spans: Span[] = [];
  for (const shape of shapes)
    for (const match of text.matchAll(shape)) {
      const value = match[1] ?? match[0];
      const start = match.index + match[0].lastIndexOf(value);
      spans.push({ start, end: start + value.length });
    }
  const open = text.replaceAll(kept, (value) => "\u0000".repeat(value.length));
  for (const match of open.matchAll(number))
    if (!ordinary.test(match[0].trim()))
      spans.push({ start: match.index, end: match.index + match[0].length });
  return [...spans, ...addresses(text)];
}
function addresses(text: string): Span[] {
  const found: Span[] = [];
  for (const match of text.matchAll(address))
    if (match[1] && !sentence.test(match[1]))
      found.push({ start: match.index, end: match.index + match[0].length });
  for (const match of text.matchAll(named)) {
    const words = plain(match[1] ?? "").match(/\p{L}{3,}/gu) ?? [];
    if (
      words.some((word) => !schoolWords.has(word) && !chatWords.has(word) && !neverNames.has(word))
    )
      found.push({ start: match.index, end: match.index + match[0].length });
  }
  for (const match of text.matchAll(parts))
    found.push({ start: match.index, end: match.index + match[0].length });
  for (const match of text.matchAll(after))
    if (!landmarks.has(plain(match[1] ?? "")))
      found.push({ start: match.index, end: match.index + match[0].length });
  for (const match of text.matchAll(home)) {
    const whole = match[1] ?? "";
    const stop = sentence.exec(whole)?.index ?? whole.length;
    const words = plain(whole.slice(0, stop)).split(/\s+/u).slice(1);
    const start = match.index + match[0].length - whole.length;
    if (words.some((word) => word.length > 2 && !landmarks.has(word)))
      found.push({ start, end: start + stop });
  }
  return found;
}
