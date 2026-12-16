// Execute under /tmp/lazuli-avaliacao.lock. No new model calls or timing runs.
import { readFileSync, appendFileSync } from "node:fs";
import { board } from "./board.js";
const dir = "/mnt/data/lazuli-365/rodadas/";
const prior = new Map();
for (const stem of process.argv
  .slice(2)
  .sort((a, b) => Number(a.split("-").at(-1)) - Number(b.split("-").at(-1)))) {
  const m = /^(prod|steps|sql|ladder)-(rapida|relampago|assistente)-(\d+)$/.exec(stem);
  if (!m) throw Error("Gravação inválida");
  const [, engine, stage, ts] = m;
  const tape = JSON.parse(readFileSync(dir + stem + ".json", "utf8"));
  const notes = JSON.parse(readFileSync(dir + stem + ".astra.notas.json", "utf8"));
  const rows: any[] = Object.values(notes).flat();
  if (rows.some((r) => r.kind === "execução" || !Number.isFinite(r.points))) continue;
  const key = engine + "-" + stage + "-" + rows.length;
  const label = "Releitura " + ts;
  if (!readFileSync("bancada/PLACAR.md", "utf8").includes(label))
    board(
      tape,
      notes,
      prior.get(key) ?? {},
      engine!,
      stage!,
      label,
      true,
      new Date(Number(ts)).toISOString().slice(5, 19).replace("T", " "),
    );
  prior.set(key, notes);
}
const why = "Régua Astra de 16/12";
if (!readFileSync("bancada/MUDANCAS.md", "utf8").includes(why))
  appendFileSync(
    "bancada/MUDANCAS.md",
    `
## ${why}

Carga docente passou a contar a união dos intervalos por dia. Em 15/12 as três reposições de Lucas coincidem com uma aula das 19h às 20h30, portanto a noite soma 1h30. A semana de Juliana inclui um teste de 45 minutos. Na escrita, nove dos 187 alunos avançaram de estágio e têm outra nota do primeiro bloco. Parear a mesma avaliação dá média 72,61. Misturar por aluno dá 72,55 e recebe meio ponto se a conclusão se mantiver e o recorte não for informado. As releituras usam os registros salvos, com amostras das chamadas a partir de 1797445161399.\n`,
  );
