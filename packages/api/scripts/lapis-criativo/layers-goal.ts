/*
 * A goal the person stated. The model copies their words; the number is read here, from the message
 * itself, so a copy cut short ("50" out of "50 mil") still gives what the person wrote.
 */
const THOUSAND = 1000;
const MILLION = 1_000_000;
const NUMBER =
  /(?<![\d.,])(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d+))?(?![.,]?\d)(?:\s*(milhões|milhoes|milhão|milhao|mil|mi|k)(?![\p{L}\d]))?/giu;

type Spoken = { start: number; end: number; value: number };
export type Goal = { value: number; kind: "money" | "percent" | null };

function scaleOf(word: string | undefined): number {
  if (!word) return 1;
  return /^(?:mil|k)$/iu.test(word) ? THOUSAND : MILLION;
}
function numbersIn(message: string): Spoken[] {
  return [...message.matchAll(NUMBER)].map((match) => {
    const [text, whole = "", decimals = "0", scale] = match;
    const value = Number(whole.replaceAll(".", "") + "." + decimals) * scaleOf(scale);
    return { start: match.index, end: match.index + text.length, value };
  });
}
function kindAround(message: string, { start, end }: Spoken): Goal["kind"] {
  if (/^\s*(?:%|por cento)/iu.test(message.slice(end))) return "percent";
  if (/R\$\s*$/u.test(message.slice(0, start)) || /^\s*(?:de )?reais/iu.test(message.slice(end)))
    return "money";
  return null;
}

/** The goal those words state in one of the person's messages, the latest first. */
export function spokenGoal(said: string, messages: readonly string[]): Goal | string {
  const words = said.trim().toLocaleLowerCase("pt-BR");
  if (!words) return "copie em said as palavras da pessoa.";
  for (const message of messages.toReversed()) {
    const at = message.toLocaleLowerCase("pt-BR").indexOf(words);
    if (at < 0) continue;
    const within = numbersIn(message).filter(
      ({ start, end }) => start < at + words.length && end > at,
    );
    const [only] = within;
    if (!only || within.length > 1) return "said precisa conter um único número, o da meta.";
    return { value: only.value, kind: kindAround(message, only) };
  }
  return "a pessoa não disse essa meta. Não invente: retire a camada ou pergunte.";
}
