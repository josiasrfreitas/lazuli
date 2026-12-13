// node --import tsx packages/worker-handlers/scripts/chart-samples.mjs [output-directory]
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { strFromU8, unzipSync } from "fflate";
import { buildChartWorkbook } from "../src/exports/chart-workbook.ts";

const temp = mkdtempSync(path.join(tmpdir(), "lazuli-chart-"));
const out = path.resolve(process.argv[2] ?? path.join(temp, "samples"));
mkdirSync(out, { recursive: true });
const months = "Jan Fev Mar Abr Mai Jun Jul Ago Set Out Nov Dez".split(" ");
const groups = ["Turma A", "Turma B", "Turma C"];
const attendance = [
  { minimum: 24, step: 7, range: 13 },
  { minimum: 15, step: 5, range: 9 },
  { minimum: 9, step: 3, range: 5 },
];
const kinds = {
  colunas: ["bar", "bar", "bar"],
  linhas: ["line", "line", "line"],
  areas: ["area", "area", "area"],
  combinado: ["bar", "bar", "line"],
};
const files = [];
for (const [name, series] of Object.entries(kinds)) {
  const file = path.join(out, name + ".xlsx");
  files.push(file);
  writeFileSync(
    file,
    await buildChartWorkbook(
      {
        title: "Presenças mensais por turma",
        filters: [
          { label: "Escola", value: "Exemplo fictício" },
          { label: "Ano", value: "2025" },
        ],
        columns: [
          { key: "mes", label: "Mês", type: "text" },
          ...groups.map((key) => ({ key, label: key, type: "integer" })),
        ],
        rows: months.map((mes, index) => ({
          mes,
          ...Object.fromEntries(
            attendance.map(({ minimum, step, range }, position) => [
              groups[position],
              minimum + ((index * step) % range),
            ]),
          ),
        })),
        totals: groups,
        chart: {
          category: "mes",
          valueAxisLabel: "Presenças",
          series: series.map((kind, index) => ({
            column: groups[index],
            kind,
            stack: kind === "area" ? "turmas" : undefined,
          })),
        },
      },
      new Date("2026-01-02T13:30:00Z"),
    ),
  );
}
process.stdout.write(out + "\n");
if (spawnSync("soffice", ["--version"]).error) {
  process.stdout.write("Sem LibreOffice. Conversão ignorada.\n");
} else {
  for (const format of ["pdf", "xlsx"]) {
    execFileSync(
      "soffice",
      [
        "-env:UserInstallation=" + pathToFileURL(path.join(temp, "profile")).href,
        "--headless",
        "--convert-to",
        format,
        "--outdir",
        temp,
        ...files,
      ],
      { stdio: "inherit", timeout: 60_000 },
    );
  }
  for (const name of Object.keys(kinds)) {
    const converted = unzipSync(readFileSync(path.join(temp, name + ".xlsx")));
    assert.match(strFromU8(converted["xl/charts/chart1.xml"]), /Dados/);
    const pdf = path.join(temp, name + ".pdf");
    const page = execFileSync("pdftotext", ["-f", "1", "-l", "1", pdf, "-"], { encoding: "utf8" });
    for (const group of groups) assert.ok(page.includes(group), page);
    execFileSync("pdftoppm", ["-singlefile", "-png", "-r", "110", pdf, path.join(out, name)]);
  }
}
