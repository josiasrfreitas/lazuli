import { randomInt } from "node:crypto";
import { z } from "zod/v4";
const row = z.object({
  aluno: z.string().uuid(),
  turma: z.string().uuid().nullable(),
  dia: z.iso.date(),
  faixa: z.enum(["Até 11 anos", "12 a 17 anos", "18 anos ou mais", "Idade não informada"]),
  valores: z.array(z.number().nullable()),
});
export function conversation(): {
  reverse: Map<string, string>;
  project: (input: object) => {
    pessoa: string;
    turma: string | null;
    mes: string;
    faixa: string;
    valores: (number | null)[];
  };
} {
  const reverse = new Map<string, string>();
  const aliases = new Map<string, string>();
  function alias(prefix: "pessoa" | "turma", id: string): string {
    const key = prefix + id;
    const existing = aliases.get(key);
    if (existing) return existing;
    let token;
    do {
      token = prefix + "_" + String(randomInt(1, 2 ** 46));
    } while (reverse.has(token));
    aliases.set(key, token);
    reverse.set(token, id);
    return token;
  }
  return {
    reverse,
    project(input: object) {
      const { aluno, turma, dia, faixa, valores } = row.parse(input);
      return {
        pessoa: alias("pessoa", aluno),
        turma: turma ? alias("turma", turma) : null,
        mes: dia.slice(0, 7),
        faixa,
        valores,
      };
    },
  };
}
