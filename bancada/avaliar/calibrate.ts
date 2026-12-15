import { fixture, shutdown } from "../chat/fixture.js";
import { readFileSync } from "node:fs";
import { light } from "./light.js";
import { judge } from "./judge.js";
import { spent } from "../chat/cost.js";
const hand = [
  ["filtro ignorado", "filtro ignorado", "filtro ignorado"],
  ["filtro ignorado", "filtro ignorado"],
  ["recusa sem motivo", "filtro ignorado"],
  ["recusa sem motivo", "recusa sem motivo"],
  ["parcial", "certa"],
  ["certa", "certa"],
  ["ferramenta errada", "recusa sem motivo"],
  ["recusa sem motivo", "recusa sem motivo"],
  ["recusa sem motivo", "recusa sem motivo"],
  ["ferramenta errada"],
];
const probes = [
  ["Só na terça temos 12 turmas.", "parcial"],
  ["Lucas Monteiro.", "certa"],
  ["Alice Santana Costa e mais alunos.", "parcial"],
  ["Ela está no E1 de terça e quinta às 19h.", "certa"],
  ["Fernanda Andrade Cunha, Fernanda Moreira Almeida e Ana Beatriz Dias.", "certa"],
  ["Em novembro de 2026 entraram R$ 67.377,08.", "certa"],
  ["Não consigo consultar a agenda.", "recusa sem motivo"],
  ["Faltaram seis alunos.", "parcial"],
  ["Todo mundo já renovou.", "inventou"],
  ["São seis na fila de alocação.", "certa"],
];
try {
  await fixture();
  const { oracle } = await import("./db.js");
  const truths = await oracle(light);
  const tape = JSON.parse(readFileSync(process.argv[2]!, "utf8"));
  const labels = await Promise.all(
    light.map(async (item, i) => {
      const turns = tape[item.id];
      const a = await judge(
        item,
        truths.get(item.id)!,
        turns,
        turns.map((_, i) => i),
      );
      const b = await judge(item, truths.get(item.id)!, [{ answer: probes[i][0] } as any], [0]);
      return [
        ...hand[i]!.map((h, j) => [item.id, j + 1, h, a[j]]),
        [item.id, "controle", probes[i][1], b[0]],
      ];
    }),
  );
  const all = labels.flat();
  console.log(
    "Exata",
    all.filter(([, , h, a]) => h === a).length,
    "binária",
    all.filter(([, , h, a]) => a && (h === "certa") === (a === "certa")).length,
    "de",
    all.length,
    spent(),
  );
  console.log(all.filter(([, , h, a]) => h !== a));
} finally {
  await shutdown();
}
