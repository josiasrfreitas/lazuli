import type { JsonValue } from "../catalog/definition.js";
const months =
  "janeiro fevereiro março abril maio junho julho agosto setembro outubro novembro dezembro".split(
    " ",
  );
function month(value: string, year: string): string {
  return year + "-" + String(months.indexOf(value) + 1).padStart(2, "0");
}
// Return unrecognized input unchanged for the normal closed validation error.
export async function chatPeriod(
  value: string,
  { today, semester }: { today: string; semester: () => Promise<JsonValue> },
): Promise<JsonValue> {
  const text = value.trim().toLowerCase();
  const current = today.slice(0, "AAAA-MM".length);
  if (text === "este mês" || text === "mês atual") return { from: current, to: current };
  if (text === "último semestre" || text === "ultimo semestre") return semester();
  const iso = /^(\d{4}-\d{2})(?:\s*\.\.\s*(\d{4}-\d{2}))?$/u.exec(text);
  if (iso) return { from: iso[1]!, to: iso[2] ?? iso[1]! };
  const natural = /^(?:de )?([a-zç]+)(?: de (\d{4}))? (?:a|até) ([a-zç]+) de (\d{4})$/u.exec(text);
  if (natural)
    return {
      from: month(natural[1]!, natural[2] ?? natural[4]!),
      to: month(natural[3]!, natural[4]!),
    };
  return value;
}
