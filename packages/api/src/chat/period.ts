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
  { today, semester }: { today: string; semester: (selector?: string) => Promise<JsonValue> },
): Promise<JsonValue> {
  const text = value.trim().toLowerCase();
  const current = today.slice(0, "AAAA-MM".length);
  if (["este mês", "mês atual"].includes(text)) return { from: current, to: current };
  if (["último semestre", "ultimo semestre"].includes(text)) return semester();
  if (["semestre atual", "este semestre"].includes(text)) return semester("current");
  const school = /^(?:semestre (?:letivo )?)?(\d{4}\.[12])$/u.exec(text);
  if (school) return semester(school[1]);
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

export function closedMonths(period: JsonValue, today: string): JsonValue {
  if (!period || typeof period !== "object" || Array.isArray(period)) return null;
  const { from, to } = period;
  if (typeof from !== "string" || typeof to !== "string") return null;
  const start = new Date(from);
  if (start.getUTCDate() !== 1) start.setUTCMonth(start.getUTCMonth() + 1, 1);
  const end = new Date(to < today ? to : today);
  if (to < today) end.setUTCDate(end.getUTCDate() + 1);
  end.setUTCDate(0);
  const month = (date: Date): string => date.toISOString().slice(0, "YYYY-MM".length);
  return start <= end ? { from: month(start), to: month(end) } : null;
}
