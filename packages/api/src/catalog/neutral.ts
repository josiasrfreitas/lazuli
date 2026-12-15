import type { Row } from "./definition.js";
// Category does not imply an enum. Class codes, track and semester names are staff input.
const labels = new Map([
  ["turma", "Turma"],
  ["trilha", "Trilha"],
  ["trilha_turma", "Trilha"],
  ["estagio", "Estágio"],
  ["estagio_turma", "Estágio"],
  ["estagio_destino", "Estágio"],
  ["semestre", "Semestre"],
  ["semestre_turma", "Semestre"],
  ["semestre_alvo", "Semestre"],
  ["campanha", "Campanha"],
  ["origem", "Origem"],
  ["grupo", "Grupo"],
  ["anterior", "Semestre"],
]);
export function label(name: string): string | undefined {
  return labels.get(name.split(".").at(-1)!);
}
function letters(position: number): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  const prefix = Math.floor(position / alphabet.length);
  return (prefix ? letters(prefix - 1) : "") + alphabet[position % alphabet.length];
}
export function neutralRows(rows: Row[]): Row[] {
  const aliases = new Map<string, Map<string, string>>();
  return rows.map((row) =>
    Object.fromEntries(
      Object.entries(row).map(([key, value]) => {
        const kind = label(key);
        if (!kind || typeof value !== "string") return [key, value];
        const values = aliases.get(key) ?? new Map<string, string>();
        aliases.set(key, values);
        if (!values.has(value)) values.set(value, kind + " " + letters(values.size));
        return [key, values.get(value)!];
      }),
    ),
  );
}
