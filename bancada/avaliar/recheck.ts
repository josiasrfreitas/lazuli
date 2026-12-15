import { fixture, shutdown } from "../chat/fixture.js";
import { light } from "./light.js";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { check } from "./score.js";
import { strictEqual } from "node:assert";
const dir = "/mnt/data/lazuli-365/rodadas/";
const latest = {};
const manual: Record<string, string> = {
  "1797359640240": "11111111101111111111",
  "1797358947439": "00000000001110000000",
  "1797359162836": "10",
  "1797359170417": "11",
  "1797359126464": "11",
  "1797359141482": "00",
};
let agreed = 0,
  n = 0;
try {
  await fixture();
  const { oracle } = await import("./db.js");
  const truths = await oracle(light);
  for (const f of readdirSync(dir)
    .filter((f) => /relampago-\d+.json$/.test(f))
    .sort((a, b) => a.slice(-18).localeCompare(b.slice(-18)))) {
    const [engine, , stamp] = f.split(".")[0].split("-");
    const tape = JSON.parse(readFileSync(dir + f, "utf8"));
    const scores = {};
    let binary = "";
    for (const item of light) {
      if (!tape[item.id]) continue;
      scores[item.id] = truths.get(item.id)!.map((t, i) => {
        const answer = tape[item.id][i]?.answer ?? "";
        const kind = check(t, answer);
        strictEqual(typeof kind, "string");
        if (manual[stamp]) {
          const pass = manual[stamp][binary.length] === "1";
          n++;
          if (pass === (kind === "certa")) agreed++;
          else console.log("diverge", item.id, i + 1, kind);
        }
        binary += kind === "certa" ? "1" : "0";
        return { kind, q: t.q, subject: t.subject, answer, expected: JSON.stringify(t.rows) };
      });
    }
    const was = latest[engine] ?? {};
    const broken = Object.entries(scores).flatMap(([k, v]) =>
      v.flatMap((g, i) =>
        was[k]?.[i]?.kind === "certa" && g.kind !== "certa" ? [k + "." + (i + 1)] : [],
      ),
    );
    latest[engine] = { ...was, ...scores };
    console.log(f, binary.split("1").length - 1 + "/" + binary.length, binary, broken);
  }
  console.log({ agreed, n });
  strictEqual(n >= 33 && agreed / n >= 0.97, true);
  if (process.argv.includes("--save"))
    for (const [engine, grades] of Object.entries(latest))
      writeFileSync(dir + engine + "-relampago.json", JSON.stringify(grades), { mode: 0o600 });
} finally {
  await shutdown();
}
