/* Numbers of documents, bank accounts and cards, and dates of birth: short ones need a clue. */
import { digitWord, spansOf, type Span } from "./span.js";

// Every repetition has a limit, so that a hostile text costs nothing.
const gap = String.raw`[^\d\n,;?!]{0,24}?`;
export const issuer = String.raw`(?:ssp|sds|sesp|sejusp|detran|pc|pm)(?:\s{0,2}[-/]?\s{0,2}[a-z]{2}\b)?`;
const digits = String.raw`\d(?:[\s./-]{0,3}[\dxX]){4,20}`;
const paper = String.raw`cpf|cnpj|rg|rn[em]|crnm|cin|identidade|cnh|habilita[cç][aã]o|passaporte|ctps|carteira\s+de\s+trabalho|pis|pasep|ni[st]|sus|oab|documento|registro\s+geral|certid[aã]o|t[ií]tulo`;
/** What makes a number an amount or a count, and so nobody's. */
const counted = String.raw`(?!\d|,\d{2}(?!\d)|\s{0,2}(?:%|reais|real|mil|parcelas?|vezes|alun[oa]s?|pessoas|dias|aulas|turmas)(?!\p{L}))`;
const account = String.raw`(?:corrente|poupan[cç]a|banc[aá]ria|n[uú]mero|n[º°o]?|é|eh|[:=.-])`;
const ending = String.raw`(?:(?<!(?:saldo|valor|total|caixa|pre[cç]o|nota|m[eé]dia|resultado)\s)fina(?:l|is)|d[ií]gitos|termin(?:a|am|ado|ada|ando))`;
const toNumber = String.raw`(?:\s{0,3}(?:em|com|é|eh|s[aã]o|d[aeo]|cart[aã]o|cpf|celular|telefone|conta|n[uú]mero|[:=-])(?!\p{L})){0,4}`;

const papers = [
  new RegExp(
    String.raw`(?<!\p{L})(?:${paper})(?!\p{L})${gap}((?:(?<!\p{L})\p{L}{1,3}[\s-]?)?${digits}(?:\s{0,2}[-/]?\s{0,2}${issuer})?)${counted}`,
    "giu",
  ),
  // "12.345.678 SSP/AL", "123456 é o rg dela"
  new RegExp(String.raw`(?<![\p{L}\d])(${digits}\s{0,2}[-/,]?\s{0,2}${issuer})(?!\p{L})`, "giu"),
  new RegExp(
    String.raw`(?<![\p{L}\d])(${digits})\s{0,2}(?:é|eh|=|\()\s{0,2}(?:[ao]\s)?(?:n[uú]mero\s)?(?:d[ao]\s)?(?:${paper})(?!\p{L})`,
    "giu",
  ),
  // A passport or a foreigner's card, "FG123456"; a number with its check digit, "123456-7".
  /(?<![\p{L}\d_])\p{L}{1,2}-?\d{6,8}(?:-?[\dxX])?(?![\p{L}\d])/gu,
  /(?<![\d./-])\d{5,12}-[\dxX](?![\p{L}\d])/gu,
  // A CPF partly covered: "***.456.789-**".
  /(?<![\p{L}\d])(?=[*xX.\s-]{0,14}\d)(?=[\d.\s-]{0,14}[*xX])[\d*xX]{3}[.\s]?[\d*xX]{3}[.\s]?[\d*xX]{3}[-\s]?[\d*xX]{2}(?![\p{L}\d])/gu,
];
const bank = [
  new RegExp(
    String.raw`(?<!\p{L})(?:conta|c\/c|cc|ag[eê]ncia|ag|chave)(?!\p{L})[^\d\n,;?!]{0,16}?(\d{3,12}-[\dxX]|\d{5,12})${counted}`,
    "giu",
  ),
  new RegExp(String.raw`(?<!\p{L})(?:ag[eê]ncia|ag)(?!\p{L})${gap}(\d{3,5})${counted}`, "giu"),
  new RegExp(
    String.raw`(?<!\p{L})(?:conta|c\/c|poupan[cç]a|cart[aã]o)(?!\p{L})(?:\s{0,3}${account}(?!\p{L})){0,3}\s{0,3}(\d{4})${counted}`,
    "giu",
  ),
  new RegExp(String.raw`(?<!\p{L})${ending}(?!\p{L})${toNumber}\s{0,3}(\d{4})${counted}`, "giu"),
  new RegExp(
    String.raw`(?<!\p{L})(?:senha|pin|cvv|cvc|c[oó]digo\s+de\s+seguran[cç]a)(?!\p{L})(?:\s{0,3}${account}(?!\p{L})){0,3}\s{0,3}(\d{3,8})${counted}`,
    "giu",
  ),
];
/** "2026", "2026.1", "2025 2026": never a document, whatever stands before them. */
const period = /^(?:(?:19|20)\d{2}(?:[./-][12])?[\s/–-]*)+$/u;
const ofCard = /cart[aã]o[^\d\n]{0,24}$/iu;

const month =
  "janeiro|fevereiro|mar[cç]o|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro|jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez";
const day = String.raw`(?:\d{1,2}[ºo]?|(?:${digitWord}|primeiro)(?:\s+e\s+(?:${digitWord}))?)`;
const year = String.raw`(?:\d{4}|\d{2}(?!\d)|dois\s+mil(?:\s+e\s+(?:${digitWord})){0,2})`;
const date = String.raw`(?:\d{1,2}\s?[/.-]\s?\d{1,2}(?:\s?[/.-]\s?\d{2,4})?|\d{4}-\d{2}-\d{2}|\d{1,2}\s\d{1,2}\s\d{2,4}|\d{6}|\d{8}|${day}\s+(?:de\s+)?(?:${month})(?!\p{L})(?:\s+(?:de\s+)?${year})?)`;
// The plural is a search, "nascidos entre", and so is whatever "entre" or "antes de" opens.
const births = [
  new RegExp(
    String.raw`(?<!\p{L})(?:nasc|nascimento|nascid[ao]|nasceu|dn)(?!\p{L})(?:\s{0,3}(?:em|no|na|dia|data|foi|é|eh|d[aeo]l[ea]|d[aeo]|[:=.,(-])(?![\p{L}])){0,4}\s{0,3}(${date})(?![\p{L}\d])`,
    "giu",
  ),
  new RegExp(
    String.raw`(?<![\p{L}\d])(${date})\s{0,2}[,(-]?\s{0,2}(?:é\s|foi\s)?(?:[ao]\s)?(?:data\s+d[eo]\s+)?(?:nasc|nascimento|nasceu)(?!\p{L})`,
    "giu",
  ),
];

export function documents(text: string): Span[] {
  const numbers = [...papers, ...bank]
    .flatMap((shape) => spansOf(text, shape))
    .filter(({ start, end }) => {
      // "CPF em 2026.1": up to three letters may be the state of a document, or a preposition.
      const value = text.slice(start, end).replace(/^\p{L}{1,3}[\s-]?/u, "");
      return !period.test(value) || ofCard.test(text.slice(0, start));
    });
  return [...numbers, ...births.flatMap((shape) => spansOf(text, shape))];
}
