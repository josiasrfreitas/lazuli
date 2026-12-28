import { parseDateBR } from "~/lib/masks";

export type ReceiptFields = { date?: string; cents?: number; payer?: string };

const paidAmount =
  /^(?:valor (?:total pago|pago|recebido|transferido|enviado|do (?:pagamento|pix)|da (?:transacao|transferencia))|total pago|valor)\s*[:-]?\s*(?:r\$\s*)?((?:\d{1,3}(?:\.\d{3})+|\d+),\d{2})$/;
const months = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const MONTH_PREFIX_LENGTH = 3;
const naturalDate = /(\d{1,2})\s+(?:de )?([a-z]{3,9})\.?\s+(?:de )?(\d{4})\b/;
function normalizeDate(line: string): string {
  const match = naturalDate.exec(line);
  if (!match) return line;
  const [original, day, month, year] = match;
  const index = months.indexOf(month!.slice(0, MONTH_PREFIX_LENGTH));
  return index === -1 ? line : line.replace(original, `${day}/${index + 1}/${year}`);
}
const paidDate =
  /^(?:data(?: e hora)?(?: (?:do (?:pagamento|pix)|da (?:transacao|transferencia|efetivacao)))?|pago em|realizado em|efetuado em)\s*[:-]?\s*(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?:[, ]+ *(?:as\s+)?\d{1,2}:\d{2}(?::\d{2})?)?$/;

export function parseReceipt(text: string): ReceiptFields {
  const lines = text
    .normalize("NFD")
    .replaceAll(/[\u0300-\u036F]/g, "")
    .toLowerCase()
    .split(/\r?\n/)
    .map((line) => line.trim().replaceAll(/\s+/g, " "))
    .filter(Boolean);
  if (
    lines.some((line) =>
      /\b(?:agendad[oa]|agendamento|cancelad[oa]|pendente|estornad[oa]|nao efetuad[oa])\b/.test(
        line,
      ),
    )
  )
    return {};
  const { dates, amounts, genericAmounts } = readCandidates(lines);
  const [date] = dates;
  const selectedAmounts = amounts.size > 0 ? amounts : genericAmounts;
  const [cents] = selectedAmounts;
  const payer = payerIn(text);
  return {
    ...(dates.size === 1 ? { date: date! } : {}),
    ...(selectedAmounts.size === 1 ? { cents: cents! } : {}),
    ...(payer && { payer }),
  };
}

const payerLabel =
  /^(?:(?:dados|nome) d[oa] )?(?:pagador|remetente|quem pagou|origem|de)(?:\s*:\s*|\s+|$)(?:nome\s*:?\s*)?(.*)$/iu;
const personName = /^\p{L}[\p{L}'.]*(?: \p{L}[\p{L}'.]*){1,9}$/u;
/** The name after a label of who paid, on that line or on the next; none when there are two. */
function payerIn(text: string): string | undefined {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim().replaceAll(/\s+/g, " "))
    .filter(Boolean);
  const names = new Set(
    lines.flatMap((line, index) => {
      const found = payerLabel.exec(line);
      if (!found) return [];
      const name = found[1] || (lines[index + 1] ?? "").replace(/^nome\s*:?\s*/iu, "");
      return personName.test(name) ? [name] : [];
    }),
  );
  return names.size === 1 ? [...names][0] : undefined;
}

function amountInLine(line: string): number | undefined {
  const value = paidAmount.exec(line)?.[1];
  if (!value) return undefined;
  const cents = Number(value.replaceAll(/[.,]/g, ""));
  return Number.isSafeInteger(cents) && cents > 0 ? cents : undefined;
}
function dateInLine(line: string): string | undefined {
  const match = paidDate.exec(normalizeDate(line));
  if (!match) return undefined;
  const date = [match[1]!.padStart(2, "0"), match[2]!.padStart(2, "0"), match[3]].join("/");
  return parseDateBR(date) ? date : undefined;
}

function readCandidates(lines: string[]): {
  dates: Set<string>;
  amounts: Set<number>;
  genericAmounts: Set<number>;
} {
  const dates = new Set<string>();
  const amounts = new Set<number>();
  const genericAmounts = new Set<number>();
  for (const [index, line] of lines.entries()) {
    for (const candidate of [line, line + " " + (lines[index + 1] ?? "")]) {
      const cents = amountInLine(candidate);
      if (cents !== undefined) {
        const values = /^valor\s*[:-]?\s*(?:r\$|\d)/.test(candidate) ? genericAmounts : amounts;
        values.add(cents);
      }
      const date = dateInLine(candidate);
      if (date) dates.add(date);
    }
  }
  return { dates, amounts, genericAmounts };
}
